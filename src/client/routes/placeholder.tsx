import { Construction } from 'lucide-react'

import { PageHeader } from '@/components/page-header'
import { Card, CardContent } from '@/components/ui/card'

/** Temporary page used until a route's real screen is built. */
export function Placeholder({ title, description }: { title: string; description: string }) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} />
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-muted-foreground">
          <Construction className="size-5" />
          Coming soon.
        </CardContent>
      </Card>
    </div>
  )
}
