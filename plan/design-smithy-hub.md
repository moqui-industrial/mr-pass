# Smithy technical design for models, datasets and evaluations

Proposed implementation of the [delivery plan](smithy-hub.md). No stage is marked complete.
Baseline revisions are mr-pass c81401d, mr-mantle 9fd7ed3 and mr-moqui 679837a.
Recheck service signatures and migrations against the target revisions before implementation.

## 1. Ownership and request path

1. Resolve the site and repository through PASS. Preserve the existing mount, canonical names and redirects.
2. Call Mantle through the existing facade. Check repository access before reading or counting artifacts.
3. Resolve a ref once to a commit. Read files through Git and the existing content store.
4. Return a bounded view to PASS. Keep credentials, storage paths and internal run payloads out of responses.
5. Use existing jobs for asynchronous work. Recheck the initiating user's permissions before reading, executing or publishing.

Keep model and dataset semantics in the add-ons. Use the existing application database and built-in content storage.
Do not add a second identity service, blob store, Git server or evaluation engine.

## 2. Interface and navigation

Use the [GitHub repository layout](https://github.com/huggingface/transformers) for code and the
[Hub discovery layout](https://huggingface.co/models) for filters. Preserve Smithy's typography, colors and keyboard behavior.

| Surface | Behavior |
| --- | --- |
| Header | Show Explore, Code, Models, Datasets, Evals, one search, New and account. Keep Groups and Components under Explore. |
| Explore | Reuse the query across tabs. Show removable filters, result counts and stable sorting. Preserve state in the URL. |
| Results | Use compact rows with owner/name, summary, license and update time. Add model task, format and size or dataset splits and rows. |
| Code | Keep branch selector, file tree, README, issues, merge requests, pipelines and releases. Keep existing URLs. |
| Model | Open the card first. Show Files, Evals, Lineage and Community. Offer Use model, revision selection and verified downloads. |
| Dataset | Open the card with a small preview. Show Viewer, Files, Quality, Evals and Community. Offer Use dataset and Run evaluation. |
| Evals | List benchmarks, experiments, scorers and runs. Select compatible results for Compare. Link failures to permitted case details. |
| New and Import | Choose code, model or dataset. Select owner, visibility, source, revision and sync policy. Show bytes, rights and conflicts before submission. |
| Login and settings | Return to a validated local destination after login. Preserve filters. Show sync status, last success, next attempt, retry and off controls. |

Reuse issues and merge requests for Community. Keep file history and settings available for every kind.
Show actions only when enabled and authorized. Explain missing weights, invalid cards, pending checks and partial reports.
Distinguish an empty directory from a filtered search with no results. Offer Clear filters.
On narrow screens move filters into a labelled drawer. Keep primary actions visible. Scroll tables inside their container.
Support keyboard navigation, focus return, screen reader status updates, dark and light themes and server-rendered forms.

Use `/explore?kind=models`, `/explore?kind=datasets` and `/explore?kind=evals` relative to the site mount.
Extend the existing `/{owner}/{repo}/-/` grammar with card, viewer, quality, evals and lineage.
Use a commit query for reproducible links. Keep the Files route explicit. Preserve code repository defaults.
Check reserved names and nested group paths before registering any client API prefix.

## 3. Reuse map

| Existing records and fields | Contract |
| --- | --- |
| SmithyRepository.repositoryId, siteId, smithyGroupId, ownerPartyId, slug, visibilityEnumId, revision | Keep identity, ownership, visibility and optimistic concurrency. Reuse SmithyRepositoryParty roles. |
| GitRepository.description, branch, repositoryKind | Reuse description and default branch. Preserve remote, local and db storage semantics. |
| GitRepositoryState.headCommitId, GitRef.refName and objectId, GitObject.blobId | Resolve versions and read content. Key derived data by repository and commit. |
| GitLfsObject.repositoryId, oid, objectSize | Check repository ownership, digest and length. Never grant access from an object hash alone. |
| SmithyImportRun.sourceEnumId, sourceRepository, tokenRemoteId, options, cursorJson, countsJson, reportJson, leaseUntil, waitingUntil, statusId | Extend source choices and resume work. Keep only a credential reference. |
| SmithyImportMap.sourceType, sourceId, targetType, targetId, checksum | Make retries idempotent within site and repository. Hash provider, revision and path into sourceId. Keep readable paths in the manifest. |
| GitCommitStatus.context, state, targetUrl and GitBranchRule.requiredStatusContexts | Report checks and enforce optional merge requirements. |
| AgentDataset.agentDatasetId, datasetName, versionNum | Hold selected evaluation cases. Keep general dataset files in Git. |
| AgentDatasetItem.caseKey, inputText, groundTruth, metadataJson, sourceRunId, fromVersion, thruVersion | Map cases, expected answers, source coordinates and version intervals. Preserve approved run provenance. |
| AgentScorer.scorerTypeEnumId, serviceName, rubric, configJson, passThreshold and AgentScorerAttach | Reuse scorer definitions and attachments. Check scorer digests before and after each benchmark. |
| AgentExperiment.agentDatasetId, datasetVersion, agentId, serviceName, trials, statusId, baseExperimentId | Preserve experiment identity, version and target. Use baseExperimentId only where the existing service supports it. |
| AgentExperimentResult.itemId, trialNum, agentRunId, score, passed, cost and AgentScore.scorerId, reason, judgeJson | Read per-case results and scorer evidence. Use experiment counts, meanScore and passRate for summaries. |
| LlmModel and the built-in model catalog | Reuse configured inference targets and verified model files. A repository can exist without an endpoint. |

Never overload componentName, componentVersion, componentCommitId, agreementPath or experiment notes with unrelated metadata.
Keep GitHub-specific worker settings separate from Hub sync. A push mirror cannot implement a scheduled pull.

### Proposed additions subject to H0 schema review

Use the existing Smithy entity package. Check reusable relations and indexes before introducing each addition.
Use stable IDs for joins. Keep names and mutable paths out of foreign keys.

- Add nullable artifactKindEnumId to SmithyRepository. Null means ordinary code. Backfill nothing. A maintainer chooses the kind explicitly. Changing it preserves all paths, commits and clone URLs.
- Derive a disposable default-branch search projection from README front matter and manifests. Use existing search facilities where available.
  Index task, language, license, format, parameter count and split names. Store the indexed commit. Discard stale worker results.
  Apply current repository rights to candidates before pagination, counts and facets. Never authorize from cached metadata.
  Include hidden, archived, revoked and cross-site repositories in transport tests. Preserve existing owner and staff exceptions.
- Require a durable pull subscription for recurring sync. Key by repository and source. Store enabled, interval, last accepted commit and next due time.
  Keep attempt details on SmithyImportRun. Its temporary token reference expires at completion.
  Store a separate encrypted credential reference on the subscription. Restrict rotation to the owner. Pause on expiry or revocation.
  Notify the owner. Require a successful credential check before resuming.
- Bind a benchmark snapshot to agentDatasetId and versionNum. Record repositoryId, commitId, split, mapping digest and selected-case digest.
  Enforce uniqueness for identical source selections. Reuse a snapshot only inside the same access boundary.
- Bind experimentId to that snapshot and a pinned target manifest. Include model repository and commit when applicable.
  Record scorer digest, runner version, settings digest, publication state and reviewer. Keep one binding per experiment.
  Store the immutable manifest as protected content. Reference it by ID and checksum. Do not copy predictions or score rows.
- Reuse pipeline reports for quality findings. Add a separate relation only if those reports lack retention or access controls.
- Defer download gates until a dedicated acceptance binding and all transports enforce them.
  Contribution agreements authorize no downloads. Disable cloning for gated artifacts until Git and LFS both enforce the gate. Bind acceptance to the exact license digest, user and repository.
  Invalidate acceptance after license changes. Keep approval distinct from normal repository membership.

Use additive migrations. Index snapshot lookups by repository and commit. Index published bindings by snapshot and target.
Test old readers with null additions. Disable new writes before reverting the application. Preserve existing history.

## 4. Cards, storage and imports

Parse bounded, safe YAML front matter in README.md. Support [model](https://huggingface.co/docs/hub/model-cards)
and [dataset](https://huggingface.co/docs/hub/datasets-cards) conventions. Preserve unknown fields on edit.
Render sanitized Markdown. Reject executable tags, oversized aliases and external resource fetches.
Read base_model, datasets, pipeline_tag, library_name, language, license and dataset configurations where supplied.
Validate file paths and resolve lineage links with read checks. Label declared metadata and measured values separately.

1. Add a distinct SmithyImportSource value for Hub imports. Validate the provider, repository ID and selected revision. Use an approved provider endpoint and credential reference.
2. Resolve a commit. Inventory ordinary files, LFS pointers and provider-managed payloads. Show expected bytes and redistribution restrictions.
3. Check quotas, storage headroom, proxy limits and worker budgets. The framework default LFS object limit is 5 GiB.
   Accept compatible shards. Reject oversized single files before transfer unless operators explicitly raise the tested limit.
4. Acquire one lease per subscription. Stream into temporary storage. Resume only when the upstream validator still matches.
5. Verify byte length and payload SHA-256. Keep Git object IDs separate. Resolve provider-managed data through supported download APIs.
6. Register verified content through the existing Git/LFS path. Stage refs until every required object is readable.
   Preserve upstream commits where possible. Record upstream and local IDs if conversion changes Git history.
7. Publish by comparing the expected old ref. Stop on divergence, missing payloads or policy changes. Never force-update protected refs.
8. Schedule reindexing and checks after publication. Release leases. Clean unreferenced staging data after a retention window.

Use one-shot imports by default. Allow explicit recurring sync until disabled. Show a per-source switch and a site pause.
Off prevents new leases and publication by active workers. Recheck the setting before ref changes. Retain verified published data.
Retry transient failures with bounded backoff. Require action for expired credentials, rejected licenses and divergence.
Test restart during each phase, repeated delivery, upstream deletion and cancellation during transfer.

## 5. Downloads and interoperability

Expose a configurable compatibility base under the site mount. Keep existing APIs and Git URLs unchanged.
Start with these read contracts relative to that base. Validate against pinned client versions before freezing the routes.

| Request | Response |
| --- | --- |
| GET /api/models/{id} or /api/datasets/{id}, optionally /revision/{ref} | Authorized identity, resolved SHA, card metadata and file siblings with sizes. |
| GET /api/{models or datasets}/{id}/tree/{revision}/{path} | Paginated entries with path, type, size and LFS metadata. |
| HEAD or GET /{id}/resolve/{revision}/{path} | Model bytes or metadata with commit, ETag and length. |
| HEAD or GET /datasets/{id}/resolve/{revision}/{path} | Dataset bytes under the same read policy. |

Validate encoded refs, nested groups and paths once. Reject traversal and ambiguous IDs.
Use the Git LFS streaming path for weights. Reuse rawRange for single-range parsing where the framework does not already handle it. The existing PASS raw handler only implements ranges for video.
Send X-Repo-Commit, a stable ETag, Content-Length and Accept-Ranges. Return 206 for valid ranges and 416 for invalid ranges.
Support conditional requests. Recheck access for HEAD, ranges, raw, Git, LFS batch, object reads and caches.
Keep gated repositories restricted across every transport until enforcement is complete. Deny unsupported transports.
Never forward provider credentials to clients or redirect hosts. Keep restricted responses out of shared caches.

Test a mounted endpoint against a stub first. Test hf_hub_download and snapshot_download first. Test Transformers and load_dataset separately, including streaming and offline reuse.
Use a temporary project-specific endpoint configuration. Document unsupported operations and client versions.
Generate catalog entries with explicit pinned file URLs, sizes and hashes. Preserve existing allowed formats and trusted loader rules.
Verify authenticated catalog access before advertising private model loading. Never execute repository-supplied scripts.

## 6. Dataset viewer and quality

Read a selected configuration, split and commit. Start with CSV and JSONL. Require a reviewed Parquet reader and measured memory ceiling before enabling projected row groups.
Validate types, compression ratios, nesting, column counts and maximum cell size before rendering.
Bound page size, scanned bytes, memory and elapsed time. Return a cursor tied to revision, filters and schema.
Expire cursors on access changes. Reject arbitrary SQL. Escape cell content and formula-like exports.

Run checks against a fixed manifest. Report scope, denominator, coverage, rule version, severity and affected row coordinates.
Distinguish full scans, deterministic samples, skipped checks and failed scans. Never label missing coverage as a pass.

| Check | Method and reviewer action |
| --- | --- |
| Completeness and schema | Count missing required values, parse failures and invalid labels. Link to permitted rows. |
| Duplicates and leakage | Compare normalized case hashes within and across splits. Report exact matches separately from suspected near matches. |
| Distribution and label quality | Compare class counts and drift to a pinned baseline. Require reviewed references for accuracy claims. |
| Sensitive content | Flag likely matches for restricted review. Redact examples and keep raw values out of logs. |

Use a restricted pipeline artifact for findings. Publish only approved aggregates. Compare reports with matching rules and scope.
Use GitCommitStatus contexts such as smithy/quality and smithy/eval. Only trusted workers may satisfy required checks.

## 7. Evaluation lifecycle

The existing framework implementation lives in `runtime/components/base/framework/service/org/moqui/agent/AgentEvalServices.xml` and `AgentEval.js`.
Use a Mantle adapter with explicit repository checks. Preserve MONITOR_EVAL, MONITOR_EVAL_RUN, agent permissions and run-content checks.
Never expose privileged system screens through a public facade. Confirm system-level readers can respect the intended dataset access boundary.
Start with public cases and approved operators who already hold the required permissions.
Do not elevate callers or grant repository members global permissions.
Bind every experiment to its site, authorized snapshot and repository. Reject direct experiment IDs outside that binding.
Require an authorization review of all system readers before enabling private cases. Block private examples from external judges by default.

1. Select an immutable dataset revision, split, input mapping, expected output and case selection. Show estimated calls and cost.
2. Select an approved target and scorer set. Fix trial count, seed when supported, generation settings and runner version.
3. Validate permissions and data egress for every target, including external judges. Require review before sending private examples externally.
4. Materialize only selected cases through add#DatasetItem. Use one fresh AgentDataset per snapshot.
   Put the derived case key in metadataJson. The service takes datasetId and has no caseKey input.
   The target schema stores agentDatasetId and agentRunId. AgentExperiment.modelId identifies the judge.
   Each add increments versionNum. Record the final version and item digest only after every add succeeds.
   Keep partial datasets unpublished. Discard failed staging bindings and rebuild from pinned inputs.
   Require check#RunReadable and a redaction review screen before saving a run. Save only approved text. Exclude unapproved cases.
5. Treat completed snapshots as read-only in the adapter. The framework has no seal operation. The current start#Experiment reads the current dataset version. Rebuild historical selections in a fresh snapshot if needed.
   Prevent edits during launch. Check the recorded datasetVersion. Cancel and exclude mismatches.
6. Attach approved scorers through attach#Scorer. Record definitions, thresholds and active attachments at launch.
   Scorers remain live. Check digests again after completion. Reject changed results from comparisons and publication.
   A digest cannot detect transient edits. Require immutable scorer copies or a complete change log before claiming verified reproducibility.
7. Start one experiment per target. Require 1–10 trials and at most 200 cases times trials per experiment.
   Reject oversized selections with an explicit sampling option. Never silently truncate a benchmark.
8. Use agentId for approved agents. Keep policyWrites off. For models, select a server-approved serviceName bound to a pinned configuration.
   The service receives input and metadata. Resolve the target from trusted server configuration. Ignore target instructions in imported rows.
   The current start service has no modelId input. Block unsupported dynamic targets until a safe binding exists.
9. Let advance#Experiments process work as the starter. Recheck source access during execution. Use cancel#Experiment on cancellation or revocation.
10. Read results and scores through authorized services. Show failed, missing and completed trials separately. Keep partial runs out of rankings.

Deduplicate launches by caller, site and request key. Persist the request binding before scheduling work.
Recover interrupted launches by reconciling the binding. Require review when a previous start cannot be identified safely.
For automated runs, include source commit, target digest, benchmark digest and policy version in the key.
Require an approved execution identity and budget. Reuse SmithyRunApproval for outside contributions. Never use secrets or privileged runners for untrusted contributions.

### Publication and comparison

Keep reports private by default. Require publication permission on the benchmark and target before listing a result.
Serve the same reviewed result from both pages. Remove it from discovery on revocation or withdrawal.
Follow the [Hub benchmark pattern](https://huggingface.co/docs/hub/en/eval-results). Label external claims separately from locally verified runs.
Cohorts must match dataset commit, split, case selection, mapping, scorer configuration, trials and evaluation protocol.
Show hardware and runtime for latency comparisons. Compare cost only with matching units and observed usage.
The service-target path can return null cost. Display unavailable metrics as unknown. Keep queue time separate from inference latency.
Show reproducibility inputs and limits. Replaying a stochastic model does not guarantee identical outputs.

## 8. Optional execution

Add a playground only for an approved endpoint. Reuse endpoint identity, model configuration and request accounting.
For managed compute, submit declarative workloads through a trusted controller. Keep application records in the existing database.
Use Kubernetes Jobs for finite evaluations and training. Use Deployments and Services for persistent endpoints.
Pin images and input digests. Restrict network access, service accounts, filesystem access, GPU quotas and runtime.
Apply deadlines, cancellation and cleanup policies. Verify that failed or hung workers release resources.
Store checkpoints through existing content services with retention limits. Resume only with matching input and runner digests.
Isolate demo apps on separate origins with independent credentials. Require a separate security review before accepting user code.

## 9. Change map and verification

Paths are relative to each repository. Names marked proposed describe future files.

| Owner | Files and changes |
| --- | --- |
| mr-pass | `screen/Shared/Header.html.fancy`, `screen/Smithy/Explore.html.fancy`, `RepositoryRows.html.fancy`, `RepositoryShell.html.fancy`, `screen/assets/pass/smithy.css` for navigation and responsive views. |
| mr-pass | Under `screen/Smithy/`, extend `Smithy.js`, `New/Repository.xml`, `Import.xml` and `SmithyImport.js`. Add proposed `RepositoryDetail/{Card,Viewer,Quality,Evals,Lineage}.xml` screens and matching templates. |
| mr-pass | Extend `service/pass/SmithyRoutes.js`, `service/pass/SmithySchema.js` and `script/SmithyApi.js`. Isolate compatibility serialization in proposed `script/SmithyHubApi.js`. |
| mr-mantle | Review `entity/smithy/SmithyEntities.xml` and `SmithyViews.xml`. Add only missing fields and bindings from section 3. |
| mr-mantle | Under `service/mantle/smithy/`, extend `SmithySchema.js`, `SmithyImport.js` and `SmithyImportServices.xml`. Add proposed `SmithyHub.js` and `SmithyHubServices.xml` for guarded operations. |
| mr-moqui | Reuse ResourceEntities.xml, AgentEvalEntities.xml, LlmEntities.xml, AgentEvalServices.xml and the Git LFS reader. No initial framework schema change. |

Keep both facade schemas consistent. Use read operations for discovery, cards, previews, reports and comparison.
Use authenticated POST transitions with CSRF protection for imports, access decisions, sync, evaluations, publication and cancellation.
Return field errors for invalid inputs and conflict responses for stale revisions. Avoid revealing hidden resources through errors.

### Test matrix

- Extend `test/Smithy/SmithyAccess.spec.js`, `SmithyImport.spec.js` and `SmithyApi.spec.js`. Add proposed `SmithyHub.spec.js` for typed routes and cards.
- Extend `test/acceptance/client/SmithyWalk.spec.js`. Cover anonymous and member flows at 320, 390, 820 and 1280 pixels.
- Add Mantle fixtures for stale commits, renamed repositories, split leakage, withheld answers and cross-site isolation.
- Run provider fixtures with missing weights, valid shards, corrupted bytes, blocked redirects, duplicate deliveries and disabled sync.
- Verify HEAD, ranges, complete downloads and offline checksums using a clean client cache. Test revoked access across Git and HTTP.
- Compare a known two-case benchmark across two targets. Verify failures, cancellation, publication withdrawal and scorer changes.
- Test 200 and 201 case-trial combinations. Require explicit rejection above the limit. Retain prior results after a dataset edit.
- Record actual memory, throughput, quota use and recovery time on a representative large fixture before increasing limits.
- Exercise every switch and recovery step in the [release plan](smithy-hub.md). Keep testing evidence separate from proposed behavior.
