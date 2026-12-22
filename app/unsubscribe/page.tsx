"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { optOut } from "../alerts/actions";

export default function Unsubscribe() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return <main className="wrap">
    <div className="empty">
      <h1>{done ? "Email alerts stopped" : "Stop FirstPing emails?"}</h1>
      <p>Your in-app alerts and saved jobs will stay available.</p>
      {done ? <Link href="/" className="button">Explore jobs</Link> :
        <button className="button" disabled={pending} onClick={() => start(async () => {
          const token = location.hash.slice(1);
          if (!/^[a-f0-9]{64}$/.test(token)) return setError("Open the complete link in your email.");
          try {
            await optOut(token);
            setDone(true);
          } catch { setError("Couldn’t unsubscribe. Please try again."); }
        })}>Unsubscribe from email</button>}
      {error && <p role="alert">{error}</p>}
    </div>
  </main>;
}
