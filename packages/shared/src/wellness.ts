import { z } from "zod"

/** Home recovery tiles that open a detail view. */
export const WellnessMetricSchema = z.enum([
  "sleep",
  "hrv",
  "battery",
  "stress",
  "rhr",
  "respiration",
  "spo2",
  "calories",
])
export type WellnessMetric = z.infer<typeof WellnessMetricSchema>

export const WellnessPeriodSchema = z.enum(["7d", "30d", "90d", "1y"])
export type WellnessPeriod = z.infer<typeof WellnessPeriodSchema>

export const PERIOD_DAYS: Record<WellnessPeriod, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "1y": 365,
}

export type GuidelineSource = { label: string; title: string; url: string }
export type Guideline = {
  /** Population range; drawn as dashed lines only when `band` is true. */
  low?: number
  high?: number
  band: boolean
  sources: GuidelineSource[]
}

const doi = (id: string) => `https://doi.org/${id}`

/** General (population) guidelines with peer-reviewed sources; DOIs checked against Crossref 2026-12-04. */
export const GUIDELINES: Partial<Record<WellnessMetric, Guideline>> = {
  rhr: {
    low: 50,
    high: 90,
    // No band: trained endurance athletes are normal far below 50 and would read as "too low".
    band: false,
    sources: [
      {
        label: "Ostchega et al. 2011, CDC NHSR 41",
        title:
          "Resting pulse rate reference data for children, adolescents, and adults: United States, 1999–2008",
        url: "https://www.cdc.gov/nchs/data/nhsr/nhsr041.pdf",
      },
      {
        label: "Spodick et al. 1992, Am J Cardiol",
        title: "Operational definition of normal sinus heart rate",
        url: doi("10.1016/0002-9149(92)90947-W"),
      },
      {
        label: "Quer et al. 2020, PLOS ONE",
        title: "Inter- and intraindividual variability in daily resting heart rate (92,457 adults)",
        url: doi("10.1371/journal.pone.0227709"),
      },
      {
        label: "Sharma et al. 2017, JACC",
        title: "International recommendations for electrocardiographic interpretation in athletes",
        url: doi("10.1016/j.jacc.2017.01.015"),
      },
      {
        label: "D'Souza et al. 2014, Nat Commun",
        title:
          "Exercise training reduces resting heart rate via downregulation of the funny channel HCN4",
        url: doi("10.1038/ncomms4775"),
      },
      {
        label: "Avram et al. 2019, npj Digit Med",
        title: "Real-world heart rate norms in the Health eHeart study",
        url: doi("10.1038/s41746-019-0134-9"),
      },
    ],
  },
  respiration: {
    low: 11.8,
    high: 19.2,
    band: true,
    sources: [
      {
        label: "Natarajan et al. 2021, npj Digit Med",
        title:
          "Measurement of respiratory rate using wearable devices and applications to COVID-19 detection",
        url: doi("10.1038/s41746-021-00493-6"),
      },
    ],
  },
  spo2: {
    low: 95,
    high: 98,
    band: true,
    sources: [
      {
        label: "Gries & Brooks 1996, Chest",
        title: "Normal oxyhemoglobin saturation during sleep: how low does it go?",
        url: doi("10.1378/chest.110.6.1489"),
      },
    ],
  },
  sleep: {
    band: false,
    sources: [
      {
        label: "Watson et al. 2015, J Clin Sleep Med",
        title: "Recommended amount of sleep for a healthy adult (AASM/SRS consensus)",
        url: doi("10.5664/jcsm.4758"),
      },
    ],
  },
  hrv: {
    band: false,
    sources: [
      {
        label: "Shaffer & Ginsberg 2017, Front Public Health",
        title: "An overview of heart rate variability metrics and norms",
        url: doi("10.3389/fpubh.2017.00258"),
      },
    ],
  },
}
