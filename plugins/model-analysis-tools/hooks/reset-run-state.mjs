#!/usr/bin/env node
// Reset hook routing state at the start of each prompt-suite run.

import { resetRunState } from "./save-agent-payload-lib.mjs";

const roots = [process.env.CURSOR_PROJECT_DIR ?? process.cwd()];
resetRunState(roots);
process.stdout.write("{}\n");
