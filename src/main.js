import { changeTransportPriority } from './domain/transport-priority.js';
import { changeProductionPause } from './domain/production-control.js';
import { assignProfession, finishProfessionChanges } from './runtime/resident-profession.js';
import { appointResidentCarrier } from './runtime/appoint-resident-carrier.js';
import { advanceResidentArrival, inviteResident } from './runtime/first-resident-arrival.js';
import { advanceWoodcutterConstruction } from './runtime/woodcutter-construction.js';
import { advanceWoodcutters } from './runtime/woodcutter-harvest.js';
import { projectWoodcuttingView, renderWoodcuttingProgress } from './ui/woodcutting-view.js';
import { ActiveRuntimeProductionLogisticsLoopOrchestration } from './runtime/active-runtime-production-logistics-loop-orchestration.js';
import { RuntimeConfig } from './runtime/config.js?v=stein-1';
import { createNewGameEconomyComposition, createStartMenuComposition } from './runtime/new-game-economy-composition.js';
import { Runtime } from './runtime/runtime.js';
import { BASELINE_MINIWORLD_SCENARIO_ID, createBaselineMiniworldScenario } from './diagnostics/baseline-miniworld-scenario.js?v=im20f-1';
import { projectVisibleRuntimeState } from './render/live-runtime-render-integration.js';
import { createWorldViewCameraState } from './render/world-view-camera-state.js';
import { DEFAULT_CAMERA_CONTROL_LIMITS, panWorldViewCamera, resizeWorldViewCameraViewport, zoomWorldViewCameraAt } from './render/world-view-camera-control.js';
import { renderProjectedWorldWithCameraToCanvas } from './render/camera-world-rendering.js';
import { projectAuthoritativePopulation } from './ui/authoritative-population-projection.js?v=im19d-2';
import { GoldEconomyAdmissionFlowIntegration } from './domain/gold-economy-admission-flow-integration.js?v=im19e-1';
import { OperationalEconomyGoldSettlement } from './domain/operational-economy-gold-settlement.js?v=im19f-1';
import { projectPlayerPopulationHousingGoldFromCurrentState, renderPlayerPopulationHousingGoldProjection } from './ui/player-population-housing-gold-projection.js?v=im20d-1';
import { BrowserSaveGameStorageAdapter } from './savegame/browser-savegame-storage-adapter.js?v=stein-1';
import { PostIM13BrowserSaveContinueLifecycle } from './savegame/post-im13-browser-save-continue-lifecycle.js?v=im21f-1';
import { PlayerNewGameLifecycle } from './runtime/player-new-game-lifecycle.js?v=im21f-1';
import { RuntimeEconomyExecutionIntegration } from './runtime/runtime-economy-execution-integration.js?v=im22-1';
import { ActiveRuntimeProductionSupplyOrchestration } from './runtime/active-runtime-production-supply-orchestration.js?v=im24-1';
import { ActiveRuntimeProductionCycleTimeProgression } from './runtime/active-runtime-production-cycle-time-progression.js?v=im31-1';
import { ActiveRuntimeProductionCycleExecutionOrchestration } from './runtime/active-runtime-production-cycle-execution-orchestration.js?v=im26-1';
import { ActiveRuntimeProductionOutputAvailabilityOrchestration } from './runtime/active-runtime-production-output-availability-orchestration.js?v=im28-1';
import { ActiveRuntimeProductionReEvaluationOrchestration } from './runtime/active-runtime-production-re-evaluation-orchestration.js?v=im29-1';
const statusEl=document.querySelector('#runtime-status'),testEl=document.querySelector('#test-status'),canvas=document.querySelector('#game-canvas');if(!(canvas instanceof HTMLCanvasElement))throw new TypeError('game canvas required');const ctx=canvas.getContext('2d');if(!ctx)throw new TypeError('2d canvas context required');const runtime=new Runtime(RuntimeConfig);let activeRuntimeComposition=createStartMenuComposition(),diagnosticOverlayRenderer=null;let cameraState=createWorldViewCameraState({viewportWidth:1,viewportHeight:1,offsetX:28,offsetY:28,zoom:1});
function requireComposition(c){if(c?.kind!=='active-runtime-composition'||!c?.authoritative?.map||!c?.authoritative?.domains)throw new TypeError('complete active runtime composition required');return c;}function currentComposition(){return requireComposition(activeRuntimeComposition);}function currentAuthoritative(){return currentComposition().authoritative;}function currentResidentIdentities(){const owners=currentAuthoritative();return owners.domains.units.ids().map(id=>owners.domains.units.get(id)?.identity).filter(identity=>identity?.kind==='person-resident-identity');}function currentPopulationProjection(){const owners=currentAuthoritative();return owners.populationProjection??projectAuthoritativePopulation({assignmentIntegration:owners.residentHousingAssignment,personIdentities:currentResidentIdentities()});}function currentGoldFlowAdmission(){return currentAuthoritative().goldFlowAdmission;}function currentGoldSettlement(){return currentAuthoritative().goldSettlement;}function currentPlayerPopulationHousingGoldProjection(){const owners=currentAuthoritative();return projectPlayerPopulationHousingGoldFromCurrentState({populationProjection:currentPopulationProjection(),housingAssignmentIntegration:owners.residentHousingAssignment,currentGoldState:owners.goldEconomy.snapshot(),goldSettlementIds:[...owners.goldSettlementIds]});}function installActiveRuntimeComposition(c){activeRuntimeComposition=requireComposition(c);return activeRuntimeComposition;}function installDiagnosticOverlayRenderer(r){if(typeof r!=='function')throw new TypeError('IM-15C diagnostic overlay renderer required');diagnosticOverlayRenderer=r;return r;}function resetCameraState(){cameraState=createWorldViewCameraState({viewportWidth:Math.max(1,canvas.clientWidth),viewportHeight:Math.max(1,canvas.clientHeight),offsetX:28,offsetY:28,zoom:1});return cameraState;}function restoreCameraState(previous){cameraState=previous;return cameraState;}function resizeCanvas(){const rect=canvas.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,RuntimeConfig.render.maxDevicePixelRatio),width=Math.max(1,rect.width),height=Math.max(1,rect.height),pw=Math.max(1,Math.round(width*dpr)),ph=Math.max(1,Math.round(height*dpr));if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}ctx.setTransform(dpr,0,0,dpr,0,0);cameraState=resizeWorldViewCameraViewport(cameraState,{viewportWidth:width,viewportHeight:height});return{width,height};}
function renderCurrentWorld() {
  const {width, height} = resizeCanvas();
  const cellPixels = Math.max(24, Math.min(56, Math.floor(Math.min(width / 10, height / 8))));
  const owners = currentAuthoritative();
  const projection = projectVisibleRuntimeState({map: owners.map, domains: owners.domains});
  const woodcutting = projectWoodcuttingView(owners);
  const selected = window.IM14DWorldSelectionContext?.getContext?.()?.selected;
  const person = selected?.kind === 'person' ? owners.domains.units.get(selected.id) : null;
  const quarryId = person ? person.quarrying?.buildingId : selected?.id;
  const stoneFocusId = woodcutting?.huts.get(quarryId)?.stoneDeposit?.focusId;
  const fisheryId = person ? person.fishing?.buildingId : selected?.id;
  const fishFocusId = woodcutting?.huts.get(fisheryId)?.fishingGround?.focusId;
  const lodgeId = person ? person.hunting?.buildingId : selected?.id;
  const wildlifeFocusId = woodcutting?.huts.get(lodgeId)?.wildlife?.focusId;
  const offset = Object.freeze({x: 0, y: 0});
  const commands = renderProjectedWorldWithCameraToCanvas(ctx, projection, cameraState, {
    cellPixels, offset, woodcutting, wildlifeFocusId, fishFocusId, stoneFocusId,
    buildingSize: Math.max(14, Math.round(cellPixels * .58)),
    personRadius: Math.max(4, Math.round(cellPixels * .16)),
  });
  const view = Object.freeze({cellPixels, offset, width, height});
  const result = Object.freeze({projection, cameraState, commands, view});
  diagnosticOverlayRenderer?.(result);
  window.IM14DWorldSelectionContext?.refresh?.(result);
  renderPlayerPopulationHousingGoldProjection(currentPlayerPopulationHousingGoldProjection());
  window.IM21ARuntimeHud?.refresh?.();
  renderWoodcuttingProgress(woodcutting);
  return result;
}
function panCameraBy({deltaX=0,deltaY=0}={}){cameraState=panWorldViewCamera(cameraState,{deltaX,deltaY});return renderCurrentWorld();}function zoomCameraAt({factor,anchorX,anchorY}={}){cameraState=zoomWorldViewCameraAt(cameraState,{factor,anchorX,anchorY});return renderCurrentWorld();}function resetBaselineMiniworld(){if(runtime.state==='RUNNING')throw new Error('baseline reset not allowed while RUNNING');const c=createBaselineMiniworldScenario();installActiveRuntimeComposition(c);renderCurrentWorld();renderPlayerPopulationHousingGoldProjection(currentPlayerPopulationHousingGoldProjection());return Object.freeze({kind:'im15d-scenario-reset-result',scenarioId:c.scenarioId});}const runtimeButton=document.querySelector('[data-player-entry="runtime"]');
function renderRuntimeControlState(current=runtime.state){if(statusEl)statusEl.textContent=current;if(runtimeButton){runtimeButton.textContent='Menü';runtimeButton.dataset.runtimeState=current;runtimeButton.setAttribute('aria-label','Systemmenü öffnen');runtimeButton.setAttribute('aria-expanded',window.IM21FPlayerSystemMenu?.getState?.().mode==='PAUSE'?'true':'false');runtimeButton.removeAttribute('aria-pressed');}}
runtime.events.on('runtime.stateChanged',({current})=>renderRuntimeControlState(current));
runtime.boot();renderRuntimeControlState();
// IM-21F owns the Player-facing runtime/menu entry; Runtime remains the sole pause/resume authority.

const verificationSaveButton=document.querySelector('[data-im21d-verification-action="SAVE"]'),verificationContinueButton=document.querySelector('[data-im21d-verification-action="CONTINUE"]'),verificationStatus=document.querySelector('[data-im21d-verification-status]');function setVerificationStatus(value){if(verificationStatus)verificationStatus.textContent=String(value);}verificationSaveButton?.addEventListener('click',async event=>{event.stopPropagation();verificationSaveButton.disabled=true;try{const result=await saveToBrowserStorage();setVerificationStatus(result.status);}catch(error){setVerificationStatus(`ERROR: ${error.message}`);}finally{verificationSaveButton.disabled=false;}});verificationContinueButton?.addEventListener('click',event=>{event.stopPropagation();try{const result=continueFromBrowserStorage();setVerificationStatus(result.status);}catch(error){setVerificationStatus(`ERROR: ${error.message}`);}});
let im37ProductionLogisticsLoop=null;const initialOwners=currentAuthoritative(),initialRender=renderCurrentWorld();window.addEventListener('resize',renderCurrentWorld,{passive:true});const browserStorage=new BrowserSaveGameStorageAdapter({storage:window.localStorage, key:'neue-siedler.savegame.first-stone.v2', fallbackKey:'neue-siedler.savegame.first-wood.v2'});const im20eLifecycle=new PostIM13BrowserSaveContinueLifecycle({storage:browserStorage,runtime,getComposition:()=>currentComposition(),publishComposition:installActiveRuntimeComposition,resetCamera:resetCameraState,clearSelection:()=>window.IM14DWorldSelectionContext?.clear(),capturePresentation:()=>({camera:cameraState,selection:window.IM14DWorldSelectionContext?.getSelection?.()??null}),prepareProductionActivation:composition=>prepareIM31Activation(composition),createTransportAdapter:options=>im37ProductionLogisticsLoop.createTransportAdapter(options),restorePresentation:previous=>{restoreCameraState(previous.camera);window.IM14DWorldSelectionContext?.restore?.(previous.selection);}});const im24ProductionSupplyBase=new ActiveRuntimeProductionSupplyOrchestration({getComposition:()=>currentComposition(),publishComposition:installActiveRuntimeComposition});const im28ProductionOutputAvailability=new ActiveRuntimeProductionOutputAvailabilityOrchestration({getComposition:()=>currentComposition(),publishComposition:installActiveRuntimeComposition});let im29ProductionReEvaluation=null;const publishProductionComposition=value=>im37ProductionLogisticsLoop?im37ProductionLogisticsLoop.publishSettledComposition(value):im28ProductionOutputAvailability.publishSettledComposition(value);const im31ProductionProgression=new ActiveRuntimeProductionCycleTimeProgression({runtime,getComposition:()=>currentComposition(),publishComposition:installActiveRuntimeComposition,publishSettledComposition:publishProductionComposition});const im26ProductionCycleExecution=new ActiveRuntimeProductionCycleExecutionOrchestration({runtime,getComposition:()=>currentComposition(),publishComposition:publishProductionComposition,progression:im31ProductionProgression});im29ProductionReEvaluation=new ActiveRuntimeProductionReEvaluationOrchestration({runtime,getComposition:()=>currentComposition(),cycleExecution:im26ProductionCycleExecution,resolveProductionContext:(id,composition)=>im31ProductionProgression.resolve(id,composition)});im37ProductionLogisticsLoop=new ActiveRuntimeProductionLogisticsLoopOrchestration({runtime,carrierCellsPerSecond:2,getComposition:()=>currentComposition(),publishComposition:installActiveRuntimeComposition,outputAvailability:im28ProductionOutputAvailability,reEvaluation:im29ProductionReEvaluation,resolveProductionContext:(id,composition)=>im31ProductionProgression.resolve(id,composition)});const im24ProductionSupply=Object.freeze({evaluateAndConnect:options=>im24ProductionSupplyBase.evaluateAndConnect(options),publishDeliveredBuildingStock:options=>{const result=im24ProductionSupplyBase.publishDeliveredBuildingStock(options);im29ProductionReEvaluation.requestDeliveredSupply({publication:result});return result;}});function prepareIM31Activation(composition){const previous=currentComposition();const activation=im26ProductionCycleExecution.prepareActivation(composition);return Object.freeze({commit:()=>{activation.commit();im29ProductionReEvaluation.clearPending();},rollback:()=>{installActiveRuntimeComposition(previous);activation.rollback();}});}const im21fNewGameLifecycle=new PlayerNewGameLifecycle({
  runtime,
  createComposition:createNewGameEconomyComposition,
  prepareProductionActivation:prepareIM31Activation,
  publishComposition:installActiveRuntimeComposition,
  resetCamera:resetCameraState,
  clearSelection:()=>window.IM14DWorldSelectionContext?.clear(),
});async function saveToBrowserStorage(){return im20eLifecycle.save();}function continueFromBrowserStorage(){const result=im20eLifecycle.continueFromStorage();if(result.status==='CONTINUED'){renderCurrentWorld();renderPlayerPopulationHousingGoldProjection(currentPlayerPopulationHousingGoldProjection());}return result;}if(testEl){const playerEconomy=currentPlayerPopulationHousingGoldProjection();testEl.textContent=`Kleines Wohnhaus · TESTBUILD 1 · Population ${playerEconomy.population.count} · Housing ${playerEconomy.housing.occupancy}/${playerEconomy.housing.capacity} · Gold ${playerEconomy.gold.balance}`;testEl.dataset.pass='pending';}
function setTransportPriority(buildingId, priority) {
  if (runtime.state !== 'RUNNING' || !changeTransportPriority(currentAuthoritative(), buildingId, priority)) return false;
  renderCurrentWorld();
  return true;
}
function setProductionPaused(buildingId, paused) {
  if (runtime.state !== 'RUNNING' || !changeProductionPause(currentAuthoritative(), buildingId, paused)) return false;
  renderCurrentWorld();
  return true;
}
// Existing fishing controls and diagnostics may still use the original API.
function setFishingPaused(buildingId, paused) {
  return currentAuthoritative().domains.buildings.get(buildingId)?.identity?.definitionId === 'FISHER'
    && setProductionPaused(buildingId, paused);
}
function setProfession(personId, role) {
  const result = assignProfession(currentComposition(), personId, role);
  if (result.composition !== currentComposition()) installActiveRuntimeComposition(result.composition);
  return result.status;
}
window.CleanRuntime=Object.freeze({setProfession,setTransportPriority,setProductionPaused,setFishingPaused,config:RuntimeConfig,runtime,get world(){return currentAuthoritative().world;},get map(){return currentAuthoritative().map;},get domains(){return currentAuthoritative().domains;},get housingPopulation(){return currentAuthoritative().housingPopulation;},get residentHousingAssignment(){return currentAuthoritative().residentHousingAssignment;},get populationProjection(){return currentPopulationProjection();},get goldFlowAdmission(){return currentGoldFlowAdmission();},get goldEconomy(){return currentAuthoritative().goldEconomy;},get goldSettlement(){return currentGoldSettlement();},get goldSettlementIds(){return currentAuthoritative().goldSettlementIds;},get playerPopulationHousingGoldProjection(){return currentPlayerPopulationHousingGoldProjection();},get pathClassification(){return currentAuthoritative().pathClassification;},get pathClassificationEntries(){return currentAuthoritative().pathClassificationEntries;},get traversability(){return currentAuthoritative().traversability;},get reachabilityEvidence(){return currentAuthoritative().reachabilityEvidence;},get personNavigationValidation(){return currentAuthoritative().personNavigationValidation;},get carrierMovementEvidence(){return currentAuthoritative().carrierMovementEvidence;},get carrierNavigationValidation(){return currentAuthoritative().carrierNavigationValidation;},get runtimeNavigationValidations(){return currentAuthoritative().runtimeNavigationValidations;},renderCurrentWorld,panCameraBy,zoomCameraAt,cameraControlLimits:DEFAULT_CAMERA_CONTROL_LIMITS,cameraInputOwner:'IM-14E-UNIFIED-WORLD-INPUT',inviteResident:buildingId=>inviteResident(currentAuthoritative(),buildingId),appointCarrier:personId=>installActiveRuntimeComposition(appointResidentCarrier(currentComposition(),personId)),installActiveRuntimeComposition,getActiveRuntimeComposition:()=>currentComposition(),resetBaselineMiniworld,installDiagnosticOverlayRenderer,getCameraState:()=>cameraState,resetCameraState,saveToBrowserStorage,continueFromBrowserStorage,im20eLifecycle,im21fNewGameLifecycle,browserSaveGameStorage:browserStorage,im31ProductionProgression,im37ProductionLogisticsLoop,im24ProductionSupply,im26ProductionCycleExecution,im28ProductionOutputAvailability,im29ProductionReEvaluation,im22Economy:Object.freeze({installOneShotProductionCycle:options=>RuntimeEconomyExecutionIntegration.installOneShotProductionCycle({runtime,getComposition:()=>currentComposition(),publishComposition:publishProductionComposition,...options})})});renderPlayerPopulationHousingGoldProjection(currentPlayerPopulationHousingGoldProjection());
// Construction and forestry run on the same clock as transport. Menu pause and
// authoritative Save/Continue boundaries therefore cover every stage of a delivery.
runtime.scheduler.register({
  id: 'woodcutter-work', phase: 'work',
  tick(dtMs) {
    const before = currentComposition();
    const built = advanceWoodcutterConstruction(before, dtMs);
    const next = finishProfessionChanges(advanceResidentArrival(advanceWoodcutters(built, dtMs), dtMs));
    if (next !== before) installActiveRuntimeComposition(next);
  },
});
runtime.scheduler.onCompletedStep(() => {
  if (runtime.state === 'RUNNING') renderCurrentWorld();
});

document.title = 'Neue Siedler – Transportprioritäten';
const verificationTitle = document.querySelector('.verification-card h1');
if (verificationTitle) verificationTitle.textContent = document.title;
const verificationText = document.querySelector('.verification-card p');
if (verificationText) verificationText.textContent = 'Vorrang für Baustellen und Abholungen';
const surfaceNote = document.querySelector('.surface-note');
if (surfaceNote) surfaceNote.textContent = 'Transportprioritäten · Testversion';
void import('./ui/player-placement-confirm-cancel-interaction.js?v=im17-whole-1');void import('./ui/player-building-selection-placement-activation.js?v=im17-whole-1');void import('./ui/authoritative-construction-result-player-ui-projection.js?v=im17-whole-1');void import('./domain/player-construction-runtime-admission-contract.js?v=im17-whole-1');void import('./domain/economic-construction-requirement-contract.js?v=im17-whole-1');void import('./domain/player-placement-construction-initialization-integration.js?v=im17-whole-1');void import('./domain/construction-demand-existing-logistics-integration.js?v=im17-whole-1');void import('./domain/delivered-material-construction-progress-settlement.js?v=im17-whole-1');void import('./domain/construction-completion-integration.js?v=im17-whole-1');void import('./ui/player-construction-state-projection.js?v=im17-whole-1');void import('./im17-whole-block-runtime-evidence.js?v=im20c-verification-ownership-3');void import('./domain/operational-building-admission-contract.js?v=im18a-1');void import('./domain/operational-building-workforce-requirement-eligibility-contract.js?v=im18b-1');void import('./domain/operational-building-workforce-assignment-integration.js?v=im18c-1');void import('./domain/operational-building-production-recipe-integration.js?v=im18d-1');void import('./domain/operational-production-execution.js?v=im18e-1');void import('./domain/input-consumption-output-settlement.js?v=im18f-1');void import('./ui/player-operational-state-projection.js?v=im18g-1');
void import('./domain/residential-building-admission-contract.js?v=im19a-1');
void import('./domain/residential-housing-capacity-occupancy-integration.js?v=im19b-1');
void import('./domain/resident-housing-assignment-integration.js?v=im19c-1');
void import('./ui/authoritative-population-projection.js?v=im19d-2');
void import('./savegame/post-im13-derived-state-rebinding-integration.js?v=im20d-1');
