import { Link } from "react-router";
import { Wordmark } from "~/components/brand";
import { telHref, whatsappHref } from "~/lib/phone";
import { groupedHours } from "~/lib/time";
import type { OpeningHours, PublicSettings } from "~/lib/types";

export function SiteFooter({ settings, hours, year }: { settings: PublicSettings; hours: OpeningHours[]; year: number }) {
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(settings.map_query || `${settings.shop_name} ${settings.city}`)}`;
  const address = [settings.address_line, settings.city].filter(Boolean).join(", ");
  return (
    <footer className="on-dark bg-navy text-white/80">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.3fr_1fr_1fr_0.8fr]">
        <div>
          <Wordmark tone="dark" sub={settings.tagline || null} />
          <p className="mt-5 max-w-xs text-sm leading-relaxed">
            Order online and collect at the counter. You pay when you collect, by M-Pesa, cash or card.
          </p>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-white">Opening hours</h2>
          <dl className="mt-3 space-y-1.5 text-sm">
            {groupedHours(hours).map((g) => (
              <div key={g.label} className="flex justify-between gap-4">
                <dt>{g.label}</dt>
                <dd className="spec text-white">{g.text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-white/60">Public holidays may differ. We post changes here.</p>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-white">Visit and contact</h2>
          <ul className="mt-3 space-y-1.5 text-sm">
            {address && <li>{address}</li>}
            <li>
              <a href={mapUrl} target="_blank" rel="noreferrer" className="underline decoration-white/30 underline-offset-4 hover:text-white">
                Get directions
              </a>
            </li>
            {settings.phone && (
              <li>
                <a href={telHref(settings.phone)} className="hover:text-white">
                  Call {settings.phone}
                </a>
              </li>
            )}
            {settings.whatsapp && (
              <li>
                <a href={whatsappHref(settings.whatsapp)} target="_blank" rel="noreferrer" className="hover:text-white">
                  WhatsApp {settings.whatsapp}
                </a>
              </li>
            )}
            {settings.email && (
              <li>
                <a href={`mailto:${settings.email}`} className="hover:text-white">
                  {settings.email}
                </a>
              </li>
            )}
          </ul>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-white">Shop</h2>
          <ul className="mt-3 space-y-1.5 text-sm">
            <li>
              <Link to="/shop" className="hover:text-white">
                All products
              </Link>
            </li>
            <li>
              <Link to="/orders" className="hover:text-white">
                Your orders
              </Link>
            </li>
            <li>
              <Link to="/login" className="hover:text-white">
                Staff sign-in
              </Link>
            </li>
            <li>
              <Link to="/credits" className="hover:text-white">
                Photo credits
              </Link>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-5 text-xs text-white/55 sm:flex-row sm:justify-between sm:px-6">
          <p>
            © {year} {settings.legal_name || "Laxmi Hari Limited"}
            {settings.kra_pin ? `. KRA PIN ${settings.kra_pin}` : ""}
          </p>
          <p>Prices in Kenyan shillings and include VAT.</p>
        </div>
      </div>
    </footer>
  );
}
