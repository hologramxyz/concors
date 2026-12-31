import { ApiError, type Organization } from "@concors/api-client";
import { CreditCard, ExternalLink, RefreshCw } from "lucide-react";
import { useCallback, useState } from "react";

import { useApiResource } from "@/data/api-resource";
import { useBilling } from "@/billing/use-billing";
import { useBillingPortal } from "@/billing/use-billing-portal";
import { PaymentFailedWarning } from "@/billing/payment-failed-warning";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { BillingDisclosure } from "./billing-disclosure";
import { useMachineList } from "@/machines/use-machines";
import {
  describeEnding,
  formatMoney,
  formatMonthly,
  isExternal,
  isUndeployed,
  sizeName,
} from "@/machines/format";
import { openExternal } from "@/tauri";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format-date";
import { cn } from "cn";
import { settingsInset, settingsRow } from "@/views/settings-classes";
import { PageSection, Row, SettingsCard } from "@/views/settings-primitives";
import { describeInvoiceStatus } from "./invoice-status";

interface BillingSectionProps {
  readonly organization: Organization | undefined;
}

/**
 * How the organization pays for machines. Cards are handled on Stripe's hosted pages, opened in
 * the system browser; the status here reflects what the server learned back from Stripe.
 */
export function BillingSection({ organization }: BillingSectionProps) {
  const organizationId = organization?.id;
  const scope = organizationId === undefined ? {} : { organizationId };
  const billing = useBilling(organizationId ?? "");
  const { status, refresh: refreshBilling } = billing;
  const machines = useMachineList(organizationId);
  const rentals = machines.data?.filter(
    (machine) => !isExternal(machine) && !isUndeployed(machine) && machine.status !== "deleted",
  );
  const invoiceQuery = useApiResource(`invoices:${organizationId ?? ""}`, () =>
    api.listInvoices(scope),
  );
  const invoices = invoiceQuery.data;
  const [addingCard, setAddingCard] = useState(false);

  const reload = useCallback(() => {
    refreshBilling();
    void machines.resource.load(0, true);
    void invoiceQuery.resource.load(30_000, true);
  }, [refreshBilling, machines.resource, invoiceQuery.resource]);
  const portal = useBillingPortal(organizationId, reload);
  const busy = addingCard || portal.opening;

  function addCard() {
    setAddingCard(true);
    void billing.addCard().finally(() => setAddingCard(false));
  }

  return (
    <>
      {(portal.error ??
        billing.error ??
        (invoiceQuery.error ? describeApiError(invoiceQuery.error) : null)) && (
        <p role="alert" className="py-2 text-sm text-destructive">
          {portal.error ??
            billing.error ??
            (invoiceQuery.error ? describeApiError(invoiceQuery.error) : null)}
        </p>
      )}
      {status === null && !billing.error ? (
        <p role="status" className="text-ui text-fg-secondary not-first:mt-ds-section">
          Loading billing…
        </p>
      ) : status?.configured === false ? (
        <p className="text-ui text-fg-secondary not-first:mt-ds-section">
          This Concors server runs without billing; machines are not charged.
        </p>
      ) : status?.waived ? (
        <p className="text-ui text-fg-secondary not-first:mt-ds-section">
          Machines in this organization are not charged.
        </p>
      ) : status ? (
        <>
          <PaymentFailedWarning
            className="not-first:mt-ds-section"
            organizationId={organizationId}
            paymentFailedAt={status.paymentFailedAt}
            atRisk={null}
            onReturn={reload}
          />
          <PageSection
            title="Cloud machines"
            action={
              <Button
                variant="ghost"
                size="md"
                aria-label="Refresh machine billing"
                disabled={busy || machines.pending}
                onClick={reload}
              >
                <RefreshCw className="size-ds-icon-xs" />
                Refresh
              </Button>
            }
          >
            <SettingsCard>
              {!!machines.error && (
                <p className={cn(settingsInset, "text-ui text-fg-secondary")} role="alert">
                  Couldn’t refresh machines. Try again.
                </p>
              )}
              {rentals?.map((machine) => (
                <Row
                  key={machine.id}
                  label={machine.name}
                  hint={describeEnding(machine) ?? sizeName(machine.size)}
                >
                  <span className="text-ui font-medium text-fg-primary tabular-nums">
                    {formatMonthly(machine.monthlyPrice)}
                  </span>
                </Row>
              ))}
              {status.prices.length > 0 ? (
                <BillingDisclosure title="Compare monthly prices">
                  <ul aria-label="Monthly prices" className="px-ds-4 pb-ds-2">
                    {[...status.prices]
                      .sort(
                        (a, b) =>
                          (a.monthlyPrice?.amount ?? Infinity) -
                          (b.monthlyPrice?.amount ?? Infinity),
                      )
                      .map((price) => (
                        <li
                          key={price.size}
                          className="flex flex-wrap items-center justify-between gap-ds-2 py-ds-2 text-ui"
                        >
                          <span>{sizeName(price.size)}</span>
                          <span className="text-fg-secondary tabular-nums">
                            {price.monthlyPrice ? formatMonthly(price.monthlyPrice) : "Unavailable"}
                          </span>
                        </li>
                      ))}
                  </ul>
                </BillingDisclosure>
              ) : !rentals?.length && !machines.error ? (
                machines.pending ? (
                  <p className={cn(settingsInset, "text-ui text-fg-secondary")} role="status">
                    Loading machines…
                  </p>
                ) : (
                  <EmptyState compact inset="card" title="No monthly prices available" />
                )
              ) : null}
            </SettingsCard>
          </PageSection>
          <PageSection title="Payment method">
            <SettingsCard>
              <div className={cn(settingsInset, "pb-0 text-ui")}>
                <span className="flex flex-wrap items-center gap-ds-2">
                  {status.card ? (
                    <>
                      <CreditCard className="size-ds-icon-sm" aria-hidden="true" />
                      <span className="capitalize">{status.card.brand}</span> ••••{" "}
                      {status.card.last4}
                      <span className="text-xs">
                        {String(status.card.expMonth).padStart(2, "0")}/{status.card.expYear}
                      </span>
                      {status.paymentFailedAt && (
                        <Badge variant="destructive">Payment failed</Badge>
                      )}
                    </>
                  ) : status.hasPaymentMethod ? (
                    "Card on file"
                  ) : (
                    <Badge variant="secondary">No card yet</Badge>
                  )}
                </span>
              </div>
              <div className={settingsInset}>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant={status.hasPaymentMethod ? "outline" : "default"}
                    size="md"
                    disabled={busy || billing.checkout !== null}
                    onClick={addCard}
                  >
                    <CreditCard data-icon="inline-start" aria-hidden="true" />
                    {addingCard
                      ? "Opening…"
                      : status.hasPaymentMethod
                        ? "Add another card"
                        : "Add a card"}
                  </Button>
                  {status.hasPaymentMethod && (
                    <Button variant="outline" size="md" disabled={busy} onClick={portal.open}>
                      <ExternalLink data-icon="inline-start" aria-hidden="true" />
                      {portal.opening ? "Opening…" : "Manage billing"}
                    </Button>
                  )}
                </div>
              </div>
            </SettingsCard>
            {billing.checkout && (
              <div className="mt-3 flex gap-2">
                <Button
                  variant="link"
                  size="md"
                  onClick={() => {
                    if (billing.checkout) void openExternal(billing.checkout.url);
                  }}
                >
                  Open Stripe again
                </Button>
                <Button variant="ghost" size="md" onClick={billing.stopWaiting}>
                  Back to payment
                </Button>
              </div>
            )}
          </PageSection>
          {invoices && invoices.length > 0 && (
            <PageSection title="Invoices">
              <SettingsCard>
                <ul className="divide-y">
                  {invoices.map((invoice) => {
                    const invoiceUrl = invoice.hostedInvoiceUrl;
                    const status = describeInvoiceStatus(invoice.status);
                    return (
                      <li key={invoice.id} className={cn(settingsRow, "justify-between text-ui")}>
                        <span className="min-w-0 truncate">
                          {formatDate(invoice.createdAt)}
                          <span className="ml-2 text-xs text-muted-foreground">
                            {invoice.number ?? invoice.id}
                          </span>
                        </span>
                        <span className="flex items-center gap-3">
                          <Badge variant="outline" className={status.className}>
                            {status.label}
                          </Badge>
                          <span>{formatMoney(invoice.amountDue)}</span>
                          {invoiceUrl && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Open invoice"
                              onClick={() => void openExternal(invoiceUrl)}
                            >
                              <ExternalLink aria-hidden="true" />
                            </Button>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </SettingsCard>
            </PageSection>
          )}
        </>
      ) : null}
    </>
  );
}

function describeApiError(cause: unknown): string {
  if (cause instanceof ApiError && cause.status < 500) return cause.message;
  return describeAuthError(cause);
}
