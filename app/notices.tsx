"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const preference = "firstping-notifications";

export function Notices({ count }: { count: number }) {
  const router = useRouter();
  const previous = useRef(count);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden || localStorage.getItem(preference)) router.refresh();
    }, 60_000);
    return () => clearInterval(timer);
  }, [router]);
  useEffect(() => {
    const increased = count > previous.current;
    previous.current = count;
    if (!increased || !("Notification" in window) || Notification.permission !== "granted" ||
        !localStorage.getItem(preference)) return;
    try {
      const alert = new Notification("New matches on FirstPing", {
        body: "Your job alerts are ready to review.", tag: "firstping", icon: "/icon.svg",
      });
      alert.onclick = () => { window.focus(); router.push("/alerts"); alert.close(); };
    } catch { localStorage.removeItem(preference); }
  }, [count, router]);
  return count > 0 ? <span className="badge" aria-label={count + " unread"}>{count > 99 ? "99+" : count}</span> : null;
}

export function BrowserAlerts() {
  const [status, setStatus] = useState("");
  useEffect(() => {
    if ("Notification" in window && !("ontouchstart" in window)) {
      setStatus(Notification.permission === "denied" ? "denied"
        : localStorage.getItem(preference) && Notification.permission === "granted" ? "enabled" : "off");
    }
  }, []);
  if (!status) return null;
  if (status === "denied") return <small>Browser notifications are blocked. Your inbox still works.</small>;
  return <label className="check">
    <input type="checkbox" checked={status === "enabled"} onChange={async e => {
      if (!e.target.checked) {
        localStorage.removeItem(preference);
        setStatus("off");
      } else if (await Notification.requestPermission() === "granted") {
        localStorage.setItem(preference, "yes");
        setStatus("enabled");
      } else setStatus("denied");
    }}/>
    <span>Browser notifications<small>While FirstPing is open on this device.</small></span>
  </label>;
}
