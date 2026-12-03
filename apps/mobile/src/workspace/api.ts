import type { ApiClient } from "@concors/api-client";
import type { MobileApiCall } from "@concors/client-core";

/** Exhaustive dispatch: renderer input is never used for arbitrary property access. */
export function dispatchMobileApi(api: ApiClient, call: MobileApiCall) {
  assertCompanionApiAllowed(call);
  switch (call.method) {
    case "getMachineCatalog":
      return api.getMachineCatalog();
    case "listMachines":
      return api.listMachines(...call.args);
    case "listSharedWithMe":
      return api.listSharedWithMe();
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
    case "listMembers":
      return api.listMembers(...call.args);
    case "listConversations":
      return api.listConversations(...call.args);
    case "startConversation":
      return api.startConversation(...call.args);
    case "getConversation":
      return api.getConversation(...call.args);
    case "listMessages":
      return api.listMessages(...call.args);
    case "postMessage":
      return api.postMessage(...call.args);
    case "markConversationRead":
      return api.markConversationRead(...call.args);
    case "leaveConversation":
      return api.leaveConversation(...call.args);
    case "addConversationMembers":
      return api.addConversationMembers(...call.args);
    case "removeConversationMember":
      return api.removeConversationMember(...call.args);
    case "listChannels":
      return api.listChannels(...call.args);
    case "browseChannels":
      return api.browseChannels(...call.args);
    case "createChannel":
      return api.createChannel(...call.args);
    case "getChannel":
      return api.getChannel(...call.args);
    case "joinChannel":
      return api.joinChannel(...call.args);
    case "leaveChannel":
      return api.leaveChannel(...call.args);
    case "inviteToChannel":
      return api.inviteToChannel(...call.args);
    case "listChannelMessages":
      return api.listChannelMessages(...call.args);
    case "postChannelMessage":
      return api.postChannelMessage(...call.args);
    case "getChannelThread":
      return api.getChannelThread(...call.args);
    case "reactToChannelMessage":
      return api.reactToChannelMessage(...call.args);
    case "markChannelRead":
      return api.markChannelRead(...call.args);
    case "setChannelAlerts":
      return api.setChannelAlerts(...call.args);
    case "channelFiles":
      return api.channelFiles(...call.args);
    case "share":
      return api.share(...call.args);
  }
}

/** Product boundary applies to every mobile build, including renderer-originated RPCs. */
export function assertCompanionApiAllowed(call: MobileApiCall) {
  if (
    ![
      "listMachines",
      "listSharedWithMe",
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
      "listMembers",
      "listConversations",
      "startConversation",
      "getConversation",
      "listMessages",
      "postMessage",
      "markConversationRead",
      "leaveConversation",
      "addConversationMembers",
      "removeConversationMember",
      "listChannels",
      "browseChannels",
      "createChannel",
      "getChannel",
      "joinChannel",
      "leaveChannel",
      "inviteToChannel",
      "listChannelMessages",
      "postChannelMessage",
      "getChannelThread",
      "reactToChannelMessage",
      "markChannelRead",
      "setChannelAlerts",
      "channelFiles",
      "share",
    ].includes(call.method)
  )
    throw new Error(
      "Purchasing, subscriptions and billing are unavailable in the mobile companion.",
    );
}
