// PRE mail about new failures: schema pre (RYT-276, ADR 084). For probes only.
import { serveFailureMail } from '../_shared/failure-mail/serve.ts'

serveFailureMail('pre')
