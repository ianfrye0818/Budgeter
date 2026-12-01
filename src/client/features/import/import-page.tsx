import { useSearchParams } from 'react-router'

import { PageHeader } from '@/components/page-header'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { QuickenImport } from './quicken-import'
import { SpreadsheetImport } from './spreadsheet-import'

/** /import — monthly Quicken actuals, and the one-time spreadsheet import. */
export function ImportPage() {
  const [search, setSearch] = useSearchParams()
  const tab = search.get('tab') === 'spreadsheet' ? 'spreadsheet' : 'quicken'

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="Import" description="Bring data in from Quicken and your old spreadsheet." />
      <Tabs value={tab} onValueChange={(v) => setSearch(v === 'spreadsheet' ? { tab: v } : {}, { replace: true })}>
        <TabsList>
          <TabsTrigger value="quicken">Quicken actuals (monthly)</TabsTrigger>
          <TabsTrigger value="spreadsheet">Spreadsheet (one-time)</TabsTrigger>
        </TabsList>
        <TabsContent value="quicken" className="pt-3">
          <QuickenImport />
        </TabsContent>
        <TabsContent value="spreadsheet" className="pt-3">
          <SpreadsheetImport />
        </TabsContent>
      </Tabs>
    </div>
  )
}
