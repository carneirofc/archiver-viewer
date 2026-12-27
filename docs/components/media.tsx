import { ImageZoom } from "fumadocs-ui/components/image-zoom";
import { z } from "zod";
import { basePath } from "@/lib/site";
import recorded from "@/public/media/catalogue.json";

const catalogue = z
  .record(
    z.string(),
    z.object({
      kind: z.enum(["picture", "recording"]),
      width: z.number(),
      height: z.number(),
      themes: z.array(z.enum(["light", "dark"])).min(1),
    }),
  )
  .parse(recorded);

function find(name: string, kind: "picture" | "recording") {
  const entry = catalogue[name];
  if (entry?.kind !== kind) {
    throw new Error(`There is no ${kind} named "${name}" in public/media/catalogue.json`);
  }
  return entry;
}

const visibility = (theme: "light" | "dark", themes: string[]) => {
  if (themes.length === 1) {
    return "";
  }
  return theme === "light" ? "dark:hidden" : "hidden dark:block";
};

const address = (file: string) => `${basePath}/media/${file}`;

export function Picture({ name, alt }: { name: string; alt: string }) {
  const { width, height, themes } = find(name, "picture");

  return themes.map((theme) => (
    <div
      key={theme}
      className={`${visibility(theme, themes)} mx-auto my-6 *:w-full`}
      style={{ maxWidth: width }}
    >
      <ImageZoom
        src={address(`${name}-${theme}.webp`)}
        alt={alt}
        width={width}
        height={height}
        className="m-0 h-auto w-full rounded-lg border"
      />
    </div>
  ));
}

export function Recording({ name, label }: { name: string; label: string }) {
  const { width, height, themes } = find(name, "recording");

  return themes.map((theme) => (
    <video
      key={theme}
      className={`${visibility(theme, themes)} my-6 h-auto w-full rounded-lg border`}
      src={address(`${name}-${theme}.webm`)}
      poster={address(`${name}-${theme}.webp`)}
      width={width}
      height={height}
      aria-label={label}
      controls
      loop
      muted
      playsInline
      preload="none"
    />
  ));
}
