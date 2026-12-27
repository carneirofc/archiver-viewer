import styles from "./command.module.css";
export interface Logo {
  readonly name: string;
  readonly picture: string;
}

export const Logos = ({ logos }: { readonly logos: readonly Logo[] }) => (
  <div className={styles.logos}>
    {logos.map(({ name, picture }) => (
      <img key={name} src={picture} alt={name} />
    ))}
  </div>
);
