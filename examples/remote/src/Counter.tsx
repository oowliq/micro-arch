import { useState } from "react";

export default function Counter() {
  const [count, setCount] = useState(0);

  return (
    <section>
      <p data-testid="remote-loaded">Привет из React remote</p>
      <button
        type="button"
        data-testid="remote-counter"
        onClick={() => setCount((value) => value + 1)}
      >
        Счётчик: {count}
      </button>
    </section>
  );
}
