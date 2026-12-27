import type { Logo } from "../../app/installation";
import type { ThemeName } from "../theme";
import styles from "./command.module.css";

interface LogosProps {
  readonly logos: readonly Logo[];
  readonly theme: ThemeName;
}

export function Logos({ logos, theme }: LogosProps) {
  if (logos.length === 0) {
    return null;
  }
  const areDark = theme === "dark" && logos.every(({ darkPicture }) => darkPicture !== undefined);
  return (
    <div className={areDark ? `${styles.logos} ${styles.darkLogos}` : styles.logos}>
      {logos.map(({ name, picture, darkPicture }, place) => (
        <img key={`${place} ${name}`} src={areDark ? darkPicture : picture} alt={name} />
      ))}
    </div>
  );
}
