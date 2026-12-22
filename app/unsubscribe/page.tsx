import { notFound } from "next/navigation";
import { personalMode } from "../../lib/mode";
import UnsubscribeForm from "./form";

export default function Unsubscribe() {
  if (!personalMode()) notFound();
  return <UnsubscribeForm/>;
}
