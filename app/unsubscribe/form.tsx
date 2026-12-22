"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { optOut } from "../profile/actions";

export default function UnsubscribeForm() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return <main className="wrap">
    <div className="empty">
      <h1>{done ? "Morning emails stopped" : "Stop FirstPing emails?"}</h1>
      <p>Your saved jobs and application tracker will stay available.</p>
      {done ? <Link href="/" className="button">Explore jobs</Link> :
        <button className="button" disabled={pending} onClick={() => start(async () => {
          const token = location.hash.slice(1);
          if (!/^[a-f0-9]{64}$/.test(token)) return setError("Open the complete link in your email.");
          try {
            await optOut(token);
            setDone(true);
          } catch { setError("Couldn’t update your email preference. Please try again."); }
        })}>Stop morning emails</button>}
      {error && <p role="alert">{error}</p>}
    </div>
  </main>;
}
