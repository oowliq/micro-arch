import { Project, Node, SyntaxKind, type Expression } from "ts-morph";
class OpaqueConfig extends Error {}

export function projectServerConfig(text: string, filename: string): string {
  try {
    return projectKnownConfig(text, filename);
  } catch (error) {
    // Arbitrary factories remain valid; the bundler separately rejects compiler dependencies.
    if (error instanceof OpaqueConfig) {
      return text;
    }
    throw error;
  }
}

/** Project only build configuration away; retain the executable server closure and its dependencies. */
function projectKnownConfig(text: string, filename: string): string {
  const project = new Project({
    useInMemoryFileSystem: true,
    skipAddingFilesFromTsConfig: true,
  });
  const source = project.createSourceFile(filename, text);
  const removedBindings = new Set<Node>();
  const visited = new Set<Node>();
  const remember = (node: Node) => {
    const identifiers = node.getDescendantsOfKind(SyntaxKind.Identifier);
    if (Node.isIdentifier(node)) {
      identifiers.push(node);
    }
    for (const identifier of identifiers) {
      for (const definition of identifier.getDefinitionNodes()) {
        removedBindings.add(definition);
      }
    }
  };
  const unsupported = () => new OpaqueConfig();
  const projectExpression = (expression: Expression): void => {
    if (visited.has(expression)) {
      return;
    }
    visited.add(expression);
    if (
      Node.isParenthesizedExpression(expression) ||
      Node.isAsExpression(expression) ||
      Node.isSatisfiesExpression(expression)
    ) {
      projectExpression(expression.getExpression());
      return;
    }
    if (Node.isIdentifier(expression)) {
      const declaration = expression
        .getDefinitionNodes()
        .find(
          (node) =>
            Node.isVariableDeclaration(node) ||
            Node.isFunctionDeclaration(node),
        );
      if (declaration && Node.isVariableDeclaration(declaration)) {
        const name = declaration.getNameNode();
        if (
          Node.isIdentifier(name) &&
          name.findReferencesAsNodes().length > 1
        ) {
          throw unsupported();
        }
        const initializer = declaration.getInitializer();
        if (initializer) {
          projectExpression(initializer);
          return;
        }
      }
      if (declaration && Node.isFunctionDeclaration(declaration)) {
        projectReturns(declaration);
        return;
      }
      throw unsupported();
    }
    if (Node.isCallExpression(expression)) {
      const callee = expression.getExpression();
      const imported =
        Node.isIdentifier(callee) &&
        source
          .getImportDeclarations()
          .some(
            (declaration) =>
              declaration.getModuleSpecifierValue() === "@micro-arch/cli" &&
              declaration
                .getNamedImports()
                .some(
                  (specifier) =>
                    specifier.getName() === "defineConfig" &&
                    (specifier.getAliasNode()?.getText() ??
                      specifier.getName()) === callee.getText(),
                ),
          );
      if (!imported || expression.getArguments().length !== 1) {
        throw unsupported();
      }
      const argument = expression.getArguments()[0];
      if (!argument || !Node.isExpression(argument)) {
        throw unsupported();
      }
      remember(callee);
      const replacement = expression.replaceWithText(argument.getText());
      if (!Node.isExpression(replacement)) {
        throw unsupported();
      }
      projectExpression(replacement);
      return;
    }
    if (
      Node.isArrowFunction(expression) ||
      Node.isFunctionExpression(expression)
    ) {
      const body = expression.getBody();
      if (Node.isBlock(body)) {
        projectReturns(body);
      } else if (Node.isExpression(body)) {
        projectExpression(body);
      } else {
        throw unsupported();
      }
      return;
    }
    if (Node.isConditionalExpression(expression)) {
      projectExpression(expression.getWhenTrue());
      projectExpression(expression.getWhenFalse());
      return;
    }
    if (Node.isObjectLiteralExpression(expression)) {
      for (const property of expression.getProperties()) {
        if (Node.isSpreadAssignment(property)) {
          projectExpression(property.getExpression());
        } else if (
          ["rsbuild", "plugins", "federation"].includes(
            property.getName().replace(/^['"]|['"]$/g, ""),
          )
        ) {
          remember(property);
          property.remove();
        }
      }
      return;
    }
    throw unsupported();
  };
  const projectReturns = (node: Node) => {
    let found = false;
    node.forEachDescendant((child, traversal) => {
      if (
        Node.isArrowFunction(child) ||
        Node.isFunctionExpression(child) ||
        Node.isFunctionDeclaration(child) ||
        Node.isMethodDeclaration(child) ||
        Node.isGetAccessorDeclaration(child) ||
        Node.isSetAccessorDeclaration(child)
      ) {
        traversal.skip();
        return;
      }
      if (Node.isReturnStatement(child)) {
        const expression = child.getExpression();
        if (!expression) {
          throw unsupported();
        }
        projectExpression(expression);
        found = true;
        traversal.skip();
      }
    });
    if (!found) {
      throw unsupported();
    }
  };
  const assignment = source
    .getExportAssignments()
    .find((node) => !node.isExportEquals());
  if (assignment) {
    projectExpression(assignment.getExpression());
  } else {
    const fn = source.getFunctions().find((node) => node.isDefaultExport());
    if (!fn) {
      throw unsupported();
    }
    projectReturns(fn);
  }
  // Prune only declarations that belonged to removed build settings, not unrelated side effects.
  let changed = true;
  while (changed) {
    changed = false;
    for (const declaration of source.getDescendantsOfKind(
      SyntaxKind.VariableDeclaration,
    )) {
      const name = declaration.getNameNode();
      if (
        Node.isIdentifier(name) &&
        removedBindings.has(declaration) &&
        name.findReferencesAsNodes().length === 0
      ) {
        remember(declaration);
        declaration.remove();
        changed = true;
      }
    }
    for (const fn of source.getDescendantsOfKind(
      SyntaxKind.FunctionDeclaration,
    )) {
      const name = fn.getNameNode();
      if (
        name &&
        !fn.isExported() &&
        removedBindings.has(fn) &&
        name.findReferencesAsNodes().length === 0
      ) {
        remember(fn);
        fn.remove();
        changed = true;
      }
    }
  }
  for (const declaration of source.getImportDeclarations()) {
    if (!declaration.getImportClause()) {
      continue;
    }
    for (const specifier of declaration.getNamedImports()) {
      const name = specifier.getAliasNode() ?? specifier.getNameNode();
      if (
        Node.isIdentifier(name) &&
        name.findReferencesAsNodes().length === 0
      ) {
        specifier.remove();
      }
    }
    const defaultName = declaration.getDefaultImport();
    if (defaultName && defaultName.findReferencesAsNodes().length === 0) {
      declaration.removeDefaultImport();
    }
    const namespace = declaration.getNamespaceImport();
    if (namespace && namespace.findReferencesAsNodes().length === 0) {
      declaration.removeNamespaceImport();
    }
    if (
      !declaration.getDefaultImport() &&
      !declaration.getNamespaceImport() &&
      declaration.getNamedImports().length === 0
    ) {
      declaration.remove();
    }
  }
  return source.getFullText();
}
