import { useEffect, useState } from "react";

import { isAaEnabled } from "@/lib/env";
import { PrivyBoundary } from "@/lib/PrivyBoundary";
import { PrivyAuthProvider } from "@/lib/privyBridge";

import PokerApp from "./PokerApp";
import "./poker.css";

export default function PokerEntry() {
  const practice = new URLSearchParams(window.location.search).get("practice") === "1";
  const [wantsPrivy, setWantsPrivy] = useState(false);
  useEffect(() => {
    document.title = "Blind Bluff";
  }, []);
  return (
    <>
      <PokerApp practice={practice} onUsePrivy={setWantsPrivy} />
      {isAaEnabled && !practice && wantsPrivy && (
        <PrivyBoundary fallback={null}><PrivyAuthProvider>{null}</PrivyAuthProvider></PrivyBoundary>
      )}
    </>
  );
}
