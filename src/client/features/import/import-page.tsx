import { useSearchParams } from 'react-router'

import { PageHeader } from '@/components/page-header'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { QfxImport } from './qfx-import'
import { QuickenImport } from './quicken-import'
import { SpreadsheetImport } from './spreadsheet-import'

const TABS = ['qfx', 'quicken', 'spreadsheet'] as const
type Tab = (typeof TABS)[number]

/** /import — QFX/OFX statement files, monthly Quicken actuals, and the one-time spreadsheet import. */
export function ImportPage() {
  const [search, setSearch] = useSearchParams()
  const tab: Tab = TABS.find((t) => t === search.get('tab')) ?? 'qfx'

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="Import" description="Bring in bank statement files, Quicken exports and your old spreadsheet." />
      <Tabs value={tab} onValueChange={(v) => setSearch(v === 'qfx' ? {} : { tab: v }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="qfx">Bank files (QFX/OFX)</TabsTrigger>
          <TabsTrigger value="quicken">Quicken actuals (monthly)</TabsTrigger>
          <TabsTrigger value="spreadsheet">Spreadsheet (one-time)</TabsTrigger>
        </TabsList>
        <TabsContent value="qfx" className="pt-3">
          <QfxImport />
        </TabsContent>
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
