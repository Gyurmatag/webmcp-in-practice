/**
 * The public demo (DEMO_PUBLIC=1, the Cloudflare build) says on every page that its data is made up. Locally (the
 * talk's demos, tests and benchmark) it renders nothing, so screenshots stay as they are.
 */
export function DemoNotice() {
  if (process.env.DEMO_PUBLIC !== '1') return null;
  return (
    <p role="note" data-testid="demo-notice" className="border-b border-line bg-panel px-6 py-2 text-center text-sm text-foreground">
      <strong className="font-semibold">Demo:</strong> made-up accounts and money: nothing here is a real bank. Please don't enter real personal or card data.
    </p>
  );
}
