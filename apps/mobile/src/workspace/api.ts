import type { ApiClient } from "@concors/api-client";
import type { MobileApiCall } from "@concors/client-core";

/** Exhaustive dispatch: renderer input is never used for arbitrary property access. */
export function dispatchMobileApi(api: ApiClient, call: MobileApiCall) {
  assertCompanionApiAllowed(call);
  switch (call.method) {
    case "teamHome":
      return api.teamHome(...call.args);
    case "ensurePersonalSpace":
      return api.ensurePersonalSpace();
    case "createTeam":
      return api.createTeam(...call.args);
    case "joinTeam":
      return api.joinTeam(...call.args);
    case "teamView":
      return api.teamView(...call.args);
    case "teamCommand":
      return api.teamCommand(...call.args);
    case "createBotSetup":
      return api.createBotSetup(...call.args);
    case "botSetup":
      return api.botSetup(...call.args);
    case "cancelBotSetup":
      return api.cancelBotSetup(...call.args);
    case "createBotReplySetup":
      return api.createBotReplySetup(...call.args);
    case "issueBotReplyKey":
      return api.issueBotReplyKey(...call.args);
    case "teamKanban":
      return api.teamKanban(...call.args);
    case "devinSessions":
      return api.devinSessions(...call.args);
    case "botJobs":
      return api.botJobs(...call.args);
    case "hostJobs":
      return api.hostJobs();
    case "hostShares":
      return api.hostShares();
    case "chatShares":
      return api.chatShares(...call.args);
    case "shareChat":
      return api.shareChat(...call.args);
    case "stopChatShare":
      return api.stopChatShare(...call.args);
    case "saveChatShare":
      return api.saveChatShare(...call.args);
    case "setShareAccess":
      return api.setShareAccess(...call.args);
    case "steerChat":
      return api.steerChat(...call.args);
    case "watchChat":
      return api.watchChat(...call.args);
    case "publishChatSnapshot":
      return api.publishChatSnapshot(...call.args);
    case "assignSession":
      return api.assignSession(...call.args);
    case "updateBotJob":
      return api.updateBotJob(...call.args);
    case "teamSessionCompletion":
      return api.teamSessionCompletion(...call.args);
    case "grokTasks":
      return api.grokTasks(...call.args);
    case "botTasks":
      return api.botTasks(...call.args);
    case "teamAutomations":
      return api.teamAutomations(...call.args);
    case "changeTeamAutomation":
      return api.changeTeamAutomation(...call.args);
    case "teamRoom":
      return api.teamRoom(...call.args);
    case "sendTeamMessage":
      return api.sendTeamMessage(...call.args);
    case "teamAction":
      return api.teamAction(...call.args);
    case "updateTeamTask":
      return api.updateTeamTask(...call.args);
    case "teamActionProgress":
      return api.teamActionProgress(...call.args);
    case "getMachineCatalog":
      return api.getMachineCatalog();
    case "listMachines":
      return api.listMachines(...call.args);
    case "getMachine":
      return api.getMachine(...call.args);
    case "renameMachine":
      return api.renameMachine(...call.args);
    case "updateMachineDaemon":
      return api.updateMachineDaemon(...call.args);
    case "updateMachineIcon":
      return api.updateMachineIcon(...call.args);
    case "githubStatus":
      return api.githubStatus();
    case "connectGitHub":
      return api.connectGitHub();
    case "disconnectGitHub":
      return api.disconnectGitHub();
    case "githubAccounts":
      return api.githubAccounts(...call.args);
    case "githubRepositories":
      return api.githubRepositories(...call.args);
    case "prepareGitHubMachine":
      return api.prepareGitHubMachine(...call.args);
    case "createMachine":
      return api.createMachine(...call.args);
    case "cancelMachine":
      return api.cancelMachine(...call.args);
    case "resumeMachine":
      return api.resumeMachine(...call.args);
    case "getMachineCosts":
      return api.getMachineCosts(...call.args);
    case "listSshKeys":
      return api.listSshKeys(...call.args);
    case "addSshKey":
      return api.addSshKey(...call.args);
    case "removeSshKey":
      return api.removeSshKey(...call.args);
    case "getBillingStatus":
      return api.getBillingStatus(...call.args);
    case "createBillingSetupUrl":
      return api.createBillingSetupUrl(...call.args);
    case "createBillingPortalUrl":
      return api.createBillingPortalUrl(...call.args);
    case "listInvoices":
      return api.listInvoices(...call.args);
  }
}

/** Product boundary applies to every mobile build, including renderer-originated RPCs. */
export function assertCompanionApiAllowed(call: MobileApiCall) {
  if (
    ![
      "teamHome",
      "ensurePersonalSpace",
      "createTeam",
      "joinTeam",
      "teamView",
      "teamCommand",
      "createBotSetup",
      "botSetup",
      "cancelBotSetup",
      "createBotReplySetup",
      "issueBotReplyKey",
      "teamKanban",
      "devinSessions",
      "botJobs",
      "hostJobs",
      "hostShares",
      "chatShares",
      "shareChat",
      "stopChatShare",
      "saveChatShare",
      "setShareAccess",
      "steerChat",
      "watchChat",
      "publishChatSnapshot",
      "assignSession",
      "updateBotJob",
      "teamSessionCompletion",
      "grokTasks",
      "botTasks",
      "teamAutomations",
      "changeTeamAutomation",
      "teamRoom",
      "sendTeamMessage",
      "teamAction",
      "updateTeamTask",
      "teamActionProgress",
      "listMachines",
      "getMachine",
      "renameMachine",
      "updateMachineIcon",
      "updateMachineDaemon",
      "githubStatus",
      "connectGitHub",
      "disconnectGitHub",
      "githubAccounts",
      "githubRepositories",
      "prepareGitHubMachine",
      "listSshKeys",
      "addSshKey",
      "removeSshKey",
    ].includes(call.method)
  )
    throw new Error(
      "Purchasing, subscriptions and billing are unavailable in the mobile companion.",
    );
}
