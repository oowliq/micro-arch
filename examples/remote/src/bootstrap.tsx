import { createRoot } from "react-dom/client";
import Counter from "./Counter";

const container = document.getElementById("root");

if (!container) {
  throw new Error("Не найден корневой элемент приложения");
}

createRoot(container).render(<Counter />);
