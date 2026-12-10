import { TestRegistry, executeCases, parseCliArgs } from "./lib/harness.mjs";
import { registerTier1Tests } from "./suite-t1-happy.mjs";
import { registerTier2Tests } from "./suite-t2-boundary.mjs";
import { registerTier3Tests } from "./suite-t3-pairwise.mjs";
import { registerTier4Tests } from "./suite-t4-scenarios.mjs";

const registry = new TestRegistry();
registerTier1Tests(registry);
registerTier2Tests(registry);
registerTier3Tests(registry);
registerTier4Tests(registry);

const opts = parseCliArgs();
const summary = await executeCases(registry.cases, opts);
process.exit(summary.failed > 0 ? 1 : 0);
