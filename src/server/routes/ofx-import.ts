import { Hono } from 'hono'

import { ofxApplyRequest, ofxPreviewRequest } from '@shared/schemas'
import type { DB } from '../db'
import { applyOfx, previewOfx } from '../services/ofx-import'
import { badRequest, body } from './helpers'

/** /api/ofx-import — QFX/OFX statement files (Apple Card, Web Connect downloads). */
export function ofxImportRoutes(db: DB) {
  const r = new Hono()

  // Which accounts are in the file and what importing would do (nothing saved).
  r.post('/preview', async (c) => {
    const { file } = await body(c, ofxPreviewRequest)
    const preview = previewOfx(db, file)
    return preview.error ? badRequest(preview.error) : c.json(preview)
  })

  r.post('/apply', async (c) => {
    const { file, accountMap } = await body(c, ofxApplyRequest)
    const result = applyOfx(db, file, accountMap)
    return 'error' in result ? badRequest(result.error) : c.json(result)
  })

  return r
}
