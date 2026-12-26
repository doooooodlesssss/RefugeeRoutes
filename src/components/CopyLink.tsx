import { useState } from "react";

export function CopyLink({ id }: { id: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const link = `${location.origin}${location.pathname}?view=answer&answer=${id}`;
  const copy = () => navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false));
  return (
    <>
      <button type="button" className="btn" onClick={copy}>{copied ? "Link copied" : "Copy link"}</button>
      {copied === false && <span role="alert">Copying didn’t work. The link is {link}</span>}
    </>
  );
}
