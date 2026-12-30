// Production mail about new failures: schema public (RYT-276, ADR 084). The database wakes it.
import { serveFailureMail } from '../_shared/failure-mail/serve.ts'

serveFailureMail('public')
