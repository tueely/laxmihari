import type { Route } from "./+types/credits";

export const meta: Route.MetaFunction = () => [{ title: "Photo credits | Laxmi Hari" }];

// Photos from Unsplash (unsplash.com/license) until Laxmi Hari's own are uploaded.
const PHOTOS = [
  { where: "Cables & conduit", by: "Frames For Your Heart", id: "photo-1601462904263-f2fa0c851cb9" },
  { where: "Switches & sockets", by: "Lunyon", id: "photo-1784829054577-4e6bc11dec2d" },
  { where: "Breakers & boards", by: "Mark Kats", id: "photo-1576446470246-499c738d1c8e" },
  { where: "Lighting", by: "Jack Carter", id: "photo-1556401615-c909c3d67480" },
  { where: "Fans & water heaters", by: "Bersam", id: "photo-1576503963299-fcd31822b523" },
  { where: "Solar & backup power", by: "American Public Power Association", id: "photo-1509391366360-2e959784a276" },
  { where: "Tools & hardware", by: "Eugen Str", id: "photo-1540103711724-ebf833bde8d1" },
  { where: "Find the counter", by: "Artem Korolev", id: "photo-1765744893064-dce3184289ef" },
];

export default function Credits() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-8 pb-16 sm:px-6">
      <h1 className="stamp text-3xl text-navy sm:text-[2.6rem]">Photo credits</h1>
      <p className="mt-3 text-steel">
        These photos come from Unsplash and are used under the{" "}
        <a href="https://unsplash.com/license" className="font-semibold text-brand hover:underline" target="_blank" rel="noreferrer">
          Unsplash License
        </a>{" "}
        until the shop's own photos replace them. The typeface is Archivo, under the SIL Open Font License.
      </p>
      <table className="mt-8 w-full text-left text-sm">
        <thead className="text-steel">
          <tr className="border-b border-line">
            <th className="py-2 font-medium">Where</th>
            <th className="py-2 font-medium">Photographer</th>
          </tr>
        </thead>
        <tbody>
          {PHOTOS.map((p) => (
            <tr key={p.id} className="border-b border-line">
              <td className="py-2.5 text-navy">{p.where}</td>
              <td className="py-2.5 text-navy">{p.by}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
