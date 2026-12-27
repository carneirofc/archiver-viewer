interface SpacerRowProps {
  readonly columnCount: number;
  readonly height: number;
}

export const SpacerRow = ({ columnCount, height }: SpacerRowProps) =>
  height === 0 ? null : (
    <tr aria-hidden="true" className="spacer">
      <td colSpan={columnCount} style={{ height }} />
    </tr>
  );
