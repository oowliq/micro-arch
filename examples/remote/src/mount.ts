export function mount(container: HTMLElement) {
  const element = document.createElement('p');
  element.dataset.testid = 'remote-loaded';
  element.textContent = 'Hello from the remote';
  container.append(element);
}
