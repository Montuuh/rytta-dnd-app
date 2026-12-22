// Production notice sender: schema public (RYT-264, ADR 079). The database wakes it.
import { servePush } from '../_shared/push/serve.ts'

servePush('public')
