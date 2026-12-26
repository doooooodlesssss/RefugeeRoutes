import { useState } from "react";

/** Copies a link on this site. `to` starts with a question mark. */
export function CopyLink({ to, label = "Copy link" }: { to: string; label?: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const link = `${location.origin}${location.pathname}${to}`;
  const copy = () => navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false));
  return (
    <>
      <button type="button" className="btn" onClick={copy}>{copied ? "Link copied" : label}</button>
      {copied === false && <span role="alert" className="wrap">Copying didn’t work. The link is {link}</span>}
    </>
  );
}
