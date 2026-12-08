import Link from 'next/link';
import { categoryLabel } from '@/domain/categories';
import { Main, PageHeader } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { listPayees, payeeView } from '@/server/services/payees';
import { currentUser } from '@/server/session';

export const metadata = { title: 'Payees' };

export default async function PayeesPage() {
  const user = await currentUser();
  const payees = await listPayees(user.id);
  return (
    <>
      <PageHeader title="Payees" subtitle="Transfers can only go to saved payees. New payees are added by you, never by an assistant." />
      <Main>
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Name</TableHead>
                <TableHead>IBAN</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Default reference</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {payees.map((p) => {
                const v = payeeView(p);
                return (
                  <TableRow key={p.id}>
                    <TableCell className="text-base font-semibold">{v.name}</TableCell>
                    <TableCell className="font-mono text-sm text-muted-foreground">{v.iban}</TableCell>
                    <TableCell>{categoryLabel(p.category)}</TableCell>
                    <TableCell className="text-muted-foreground">{v.default_reference ?? '—'}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/transfers/new?to=${p.id}`}>Pay</Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      </Main>
    </>
  );
}
