import Link from "next/link";
import { Bookmark, BriefcaseBusiness, Compass, FileText, Star } from "lucide-react";
import { views, type View } from "../lib/catalog";
import { Guest } from "./controls";

export const sections = {
  explore: { name: "Explore", title: "Explore jobs", icon: Compass, sort: "Early career first" },
  saved: { name: "Saved", title: "Saved jobs", icon: Bookmark, sort: "Recently saved" },
  applications: { name: "Applications", title: "Applications", icon: BriefcaseBusiness, sort: "Recently updated" },
  watchlist: { name: "Watchlist", title: "Watchlist", icon: Star, sort: "Early career first" },
};

export function home(view: View) {
  return view === "explore" ? "/" : "/?view=" + view;
}

export function Header({ view, personal }: { view: View | "profile"; personal: boolean }) {
  return <header className="header">
    <div className="wrap topbar">
      <Link href="/" className="brand"><img src="/icon.svg" width="35" height="35" alt="" />FirstPing</Link>
      <nav aria-label="Main">
        {views.map(v => {
          const { icon: Icon, name } = sections[v];
          return <Link key={v} href={home(v)} aria-current={v === view ? "page" : undefined}>
            <Icon size={18}/>{name}
          </Link>;
        })}
        {personal && <Link href="/profile" aria-current={view === "profile" ? "page" : undefined}>
          <FileText size={18}/>My profile
        </Link>}
      </nav>
      <span className="country"><span aria-hidden="true">🇮🇳</span> India</span>
      <Guest/>
    </div>
  </header>;
}
