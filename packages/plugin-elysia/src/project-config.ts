import {
  Project,
  Node,
  SyntaxKind,
  type Expression,
  type SourceFile,
} from "ts-morph";

class OpaqueConfig extends Error {}

/** Remove build-only settings while preserving the server closure and its dependencies. */
export function projectServerConfig(text: string, filename: string): string {
  const project = new Project({
    useInMemoryFileSystem: true,
    skipAddingFilesFromTsConfig: true,
  });
  const source = project.createSourceFile(filename, text);

  try {
    const buildBindings = removeBuildSettings(source);

    removeUnusedBuildBindings(source, buildBindings);
    removeUnusedImports(source);

    return source.getFullText();
  } catch (error) {
    // Arbitrary factories remain valid; the bundler separately rejects compiler dependencies.
    if (error instanceof OpaqueConfig) {
      return text;
    }

    throw error;
  }
}

function rememberBindings(node: Node, bindings: Set<Node>): void {
  const identifiers = node.getDescendantsOfKind(SyntaxKind.Identifier);

  if (Node.isIdentifier(node)) {
    identifiers.push(node);
  }

  for (const identifier of identifiers) {
    for (const definition of identifier.getDefinitionNodes()) {
      bindings.add(definition);
    }
  }
}

function removeBuildSettings(source: SourceFile): Set<Node> {
  const buildBindings = new Set<Node>();
  const visited = new Set<Node>();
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
          throw new OpaqueConfig();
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

      throw new OpaqueConfig();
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
        throw new OpaqueConfig();
      }

      const argument = expression.getArguments()[0];

      if (!argument || !Node.isExpression(argument)) {
        throw new OpaqueConfig();
      }

      rememberBindings(callee, buildBindings);
      const replacement = expression.replaceWithText(argument.getText());

      if (!Node.isExpression(replacement)) {
        throw new OpaqueConfig();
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
        throw new OpaqueConfig();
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
          ["rsbuild", "plugins", "federation", "preset"].includes(
            property.getName().replace(/^['"]|['"]$/g, ""),
          )
        ) {
          rememberBindings(property, buildBindings);
          property.remove();
        }
      }

      return;
    }

    throw new OpaqueConfig();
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
          throw new OpaqueConfig();
        }

        projectExpression(expression);
        found = true;
        traversal.skip();
      }
    });

    if (!found) {
      throw new OpaqueConfig();
    }
  };
  const assignment = source
    .getExportAssignments()
    .find((node) => !node.isExportEquals());

  if (assignment) {
    projectExpression(assignment.getExpression());
  } else {
    const factory = source
      .getFunctions()
      .find((node) => node.isDefaultExport());

    if (!factory) {
      throw new OpaqueConfig();
    }

    projectReturns(factory);
  }

  return buildBindings;
}

// Prune only declarations that belonged to removed build settings, not unrelated side effects.
function removeUnusedBuildBindings(
  source: SourceFile,
  buildBindings: Set<Node>,
): void {
  let changed = true;

  while (changed) {
    changed = false;

    for (const declaration of source.getDescendantsOfKind(
      SyntaxKind.VariableDeclaration,
    )) {
      const name = declaration.getNameNode();

      if (
        Node.isIdentifier(name) &&
        buildBindings.has(declaration) &&
        name.findReferencesAsNodes().length === 0
      ) {
        rememberBindings(declaration, buildBindings);
        declaration.remove();
        changed = true;
      }
    }

    for (const declaration of source.getDescendantsOfKind(
      SyntaxKind.FunctionDeclaration,
    )) {
      const name = declaration.getNameNode();

      if (
        name &&
        !declaration.isExported() &&
        buildBindings.has(declaration) &&
        name.findReferencesAsNodes().length === 0
      ) {
        rememberBindings(declaration, buildBindings);
        declaration.remove();
        changed = true;
      }
    }
  }
}

function removeUnusedImports(source: SourceFile): void {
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
}
