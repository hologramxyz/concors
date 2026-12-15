import {useContext,type ReactNode} from "react";
import type {MobileState} from "@concors/client-core";
import type {WorkspaceSnapshot,WorkspaceOperation} from "@concors/protocol";
import {useAgents} from "@/agents/context";
import {MachineScope} from "@/machines/fleet";
import {FleetContext,useFleet,type Source,type Fleet} from "@/machines/fleet-context";
import {useTeam} from "@/team/state";
import {TerminalConnectionContext} from "@/terminal/connection-context";
import {WorkspaceTree} from "@/workspace/workspace-tree";
import {NewWorkspaceMenu} from "@/workspace/new-workspace-menu";
import {MachineIcon} from "@/machines/machine-icon";
import {channelKey,readChannels} from "@/personal/channels";

export function MobileFleet({host,workspace,canEdit,execute,visit,report,children}:{
 host:MobileState;workspace:WorkspaceSnapshot|null;canEdit:boolean;
 execute:(operation:WorkspaceOperation)=>Promise<void>;children:ReactNode;
}&Pick<Fleet,"visit"|"report">){
 const agents=useAgents();
 const {personal}=useTeam();
 const transport=useContext(TerminalConnectionContext);
 const focused=host.machineId??"";
 const sources=host.machines.flatMap<Source>(machine=>{
   const current=machine.id===focused;
   const index=host.inventory?.find(i=>i.machineId===machine.id);
   if(!current&&!index)return [];
   const daemon=current?transport:null;
   const snapshot=current?workspace:index?.workspace??null;
   return [{
     host:{machineId:machine.id,label:machine.name,connections:[],preferredConnectionId:null},
     icon:machine.icon,indexed:!current,agents:current?agents:index?.agents??[],
     channels:current?personal.channels:snapshot?readChannels(channelKey(host.me?.user.id??null,snapshot.machineId)):[],
     canEdit:current&&canEdit,
     connection:{workspace:snapshot,transport:daemon,state:daemon?.state??{status:"disconnected"},
       link:"connected",failed:false,
       execute:current?execute:async()=>{throw new Error("Open the project to edit it.");}},
   }];
 });
 return <FleetContext value={host.direct||sources.length===0?null:{focused,sources,visit,report,unavailable:[]}}>{children}</FleetContext>;
}

// Open the owning relay before running any command. Background metadata alone
// must never send a request through the current project's authenticated socket.
export function IndexedProjects(){
 const fleet=useFleet();
 if(!fleet||fleet.sources.length<2)return null;
 return <>{fleet.sources.filter(s=>s.indexed).map(source=>{
    const {host,connection}=source;
    return <MachineScope source={source} key={host.machineId}>
      <section aria-label={host.label}>
        <div className="flex items-center gap-2 px-2 text-xs text-muted-foreground">
          <MachineIcon icon={source.icon}/><span className="min-w-0 flex-1 truncate">{host.label}</span>
          <NewWorkspaceMenu disabled={false} onNew={()=>fleet.visit(host,{kind:"new"})} onOpen={kind=>fleet.visit(host,{kind})}/>
        </div>
        <WorkspaceTree workspace={connection.workspace} canEdit={false} collapsed={false} selection={null}
          onSelectAgent={id=>fleet.visit(host,{kind:"agent",id})}
          onSelectTab={(id,tab)=>fleet.visit(host,{kind:"project",id,tab})}
          onSelectProject={id=>fleet.visit(host,{kind:"project",id})}
          onOpenPullRequests={(projectId,repository)=>fleet.visit(host,{kind:"pull-requests",projectId,repository})}
          execute={connection.execute} onCommand={()=>fleet.report(new Error("Open this project first."))}/>
      </section>
    </MachineScope>;
 })}</>;
}
