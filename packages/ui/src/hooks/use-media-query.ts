import * as React from "react";

export function useIs2xl() {
  const [is2xl, setIs2xl] = React.useState(false);
  React.useEffect(() => {
    const mql = window.matchMedia("(min-width: 1536px)");
    const onChange = () => setIs2xl(window.innerWidth >= 1536);
    mql.addEventListener("change", onChange);
    setIs2xl(window.innerWidth >= 1536);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  return is2xl;
}
