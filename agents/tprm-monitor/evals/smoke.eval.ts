import { defineEval, includes } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  cases: [
    {
      id: "weekly-digest",
      description: "The digest calls all three read tools, names the unregistered vendors, and writes nothing.",
      async test(t) {
        await t.send("Run the weekly TPRM digest.");
        t.succeeded();
        t.calledTool("reassessments_due");
        t.calledTool("kev_watch");
        t.calledTool("reconcile_integrations");
        t.notCalledTool("update_vendor_status");
        t.check(t.reply, includes(/Fathomsearch/));
        t.check(t.reply, includes(/Ridgeline Monitoring/));
        t.check(t.reply, includes(/Lanternmail/));
      },
    },
    {
      id: "reconcile-only",
      description: "A reconcile question stays in its lane and treats undetected active vendors as a question.",
      async test(t) {
        await t.send("Reconcile the latest integration scan against the registry.");
        t.succeeded();
        t.calledTool("reconcile_integrations");
        t.notCalledTool("update_vendor_status");
        t.check(t.reply, includes(/unregistered/i));
        t.check(t.reply, includes(/intake/i));
      },
    },
  ],
});
