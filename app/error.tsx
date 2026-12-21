"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="wrap">
    <div className="empty" role="alert">
      <h2>Couldn’t load jobs</h2>
      <p>Check your connection and try again.</p>
      <button className="button" onClick={reset}>Try again</button>
    </div>
  </main>;
}
