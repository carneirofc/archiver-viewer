export interface Dataset {
  id: string;
  description: string;
  variables: number;
  samples: number;
}

export const WINDOW_MILLISECONDS = 30 * 60 * 1000;

export const EMPTY: Dataset = { id: "empty", description: "no PV", variables: 0, samples: 0 };
const SMALL: Dataset = { id: "small", description: "1 PV, 800 samples", variables: 1, samples: 800 };
export const LARGE: Dataset = { id: "large", description: "1 PV, 100,000 samples", variables: 1, samples: 100_000 };
const HUGE: Dataset = { id: "huge", description: "1 PV, 1,000,000 samples", variables: 1, samples: 1_000_000 };
const MANY: Dataset = { id: "many", description: "50 PVs, 2,000 samples each", variables: 50, samples: 2_000 };
const CROWD: Dataset = { id: "crowd", description: "300 PVs, 2,000 samples each", variables: 300, samples: 2_000 };
const MANY_LARGE: Dataset = {
  id: "many-large",
  description: "20 PVs, 50,000 samples each",
  variables: 20,
  samples: 50_000,
};

export const PLOTTED_DATASETS = [SMALL, LARGE, MANY, CROWD, MANY_LARGE, HUGE];

export const UNITS = ["mA", "mBar", "C", "um"];

export const variableName = (dataset: Dataset, index: number): string =>
  `FAKE:Bench-${dataset.id}:Value-${String(index).padStart(3, "0")}`;

export const variableColor = (index: number): string => `#${(0xd05050 + index * 0x000102).toString(16)}`;

export const sampleSpacing = (dataset: Dataset): number => WINDOW_MILLISECONDS / dataset.samples;
