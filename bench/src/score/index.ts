/**
 * The scorer's public surface. A runner needs `scoreReceipt` per receipt,
 * `aggregate` over the run, and `renderReport` / `writeReport` to commit the
 * result — nothing else here is meant to be reached into from outside.
 */

export {
	type Aggregate,
	aggregate,
	type MetricSpread,
	type Metrics,
	meanMetrics,
	metricsFor,
	type OracleAgreement,
	oracleAgreementFor,
	percentile,
	REPEAT_METRIC_KEYS,
	type RepeatAggregate,
	type RepeatMetricKey,
	summarizeRepeats,
} from "./aggregate";
export {
	type Alignment,
	alignLines,
	type LinePair,
	MATCH_THRESHOLD,
} from "./assign";
export {
	lineF1Metric,
	type MetricExtractor,
	meanPerReceipt,
	type Pair,
	type PairedComparison,
	pairedBootstrap,
	pairMeans,
	pairScores,
	receiptExactMetric,
} from "./compare";
export {
	type ComparisonMeta,
	renderComparisonReport,
} from "./compare-report";
export {
	type CompareOptions,
	compareLine,
	compareReceiptFields,
	type DateGranularity,
	type DiscountConvention,
	type FieldVerdict,
	LINE_FIELDS,
	type LineField,
	netTotalCents,
	notAttemptedFields,
	RECEIPT_FIELDS,
	type ReceiptField,
	type ScoredField,
} from "./fields";
export { nameSimilarity, namesMatch, normalizeName } from "./normalize";
export {
	type FieldTally,
	type GoldEntry,
	type HardFailureKind,
	type Prediction,
	type ReceiptScore,
	scoreReceipt,
	tallyAccuracy,
} from "./receipt";
export {
	anonymizeReceiptId,
	assertNoCorpusLeak,
	collectForbiddenStrings,
	findCorpusLeaks,
	type ReportMeta,
	renderReport,
	writeReport,
} from "./report";
