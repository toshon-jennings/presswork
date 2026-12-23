import { useEffect, useRef, useState } from "react";
import { Icon } from "../Icon";

export function ShutDown({ onBooted }: { onBooted: () => void }) {
  const [phase, setPhase] = useState<"stopping" | "off" | "booting">("stopping");
  const booted = useRef(onBooted);
  booted.current = onBooted;

  useEffect(() => {
    if (phase === "off") {
      const wake = (event: Event) => {
        event.preventDefault();
        setPhase("booting");
      };
      window.addEventListener("keydown", wake);
      window.addEventListener("click", wake);
      return () => {
        window.removeEventListener("keydown", wake);
        window.removeEventListener("click", wake);
      };
    }
    const timer = window.setTimeout(() => (phase === "stopping" ? setPhase("off") : booted.current()), phase === "stopping" ? 1100 : 1700);
    return () => window.clearTimeout(timer);
  }, [phase]);

  return (
    <div className={`shutdown is-${phase}`} role="status">
      {phase === "stopping" && <p>Washing the ink off…</p>}
      {phase === "off" && (
        <>
          <p className="shutdown-safe">It is now safe to close your publication.</p>
          <p className="shutdown-hint">Press any key or click to start again. Your work is still here.</p>
        </>
      )}
      {phase === "booting" && (
        <>
          <Icon name="logo" size={56} strokeWidth={1.2} />
          <p className="boot-name">Presswork</p>
          <span className="boot-bar" />
        </>
      )}
    </div>
  );
}
