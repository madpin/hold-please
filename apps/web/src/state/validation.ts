// Use the CSP-compatible schema interpreter before scene schemas initialize.
import { config } from "zod/v4/core";

config({ jitless: true });
