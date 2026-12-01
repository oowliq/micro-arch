import { lazy, Suspense } from "react";

const RemoteCounter = lazy(() => import("@admin/remote/Counter"));

export default function App() {
  return (
    <main>
      <h1>Micro Arch · React host</h1>
      <Suspense fallback={<p>Загрузка remote…</p>}>
        <RemoteCounter />
      </Suspense>
    </main>
  );
}
