# Smithy plan for code, models, datasets and evaluations

## Goal

Let a user discover, inspect, import, use and evaluate a versioned artifact from a Smithy repository.
Let a reviewer trace a score back to the exact inputs and reproduce the run.
Keep current code repositories, links and workflows working.

This is a proposal. The [existing Smithy design](../design-smithy.md) and [implementation record](../implementation-smithy.md) describe the starting point.

## Boundaries

- Keep one application, sign-in, database and built-in content store. Reuse repository permissions and Git history.
- Keep screens in PASS and business rules in Mantle. Require a demonstrated reusable gap for a framework change.
- Keep canonical cards and files in Git. Derive the search index from them. Reuse evaluation records for test cases and results.
- Launch without GPU capacity. Keep compute optional. Never run uploaded code during import, preview or download.
- Support existing developer tools incrementally. Publish a tested client and version matrix before claiming compatibility.

## User journeys

1. Search by task. Filter models by license, size and format. Inspect a model card and copy a pinned download.
2. Import a dataset. Inspect its schema and rows. Find duplicates and compare quality against the previous revision.
3. Select a dataset split and expected answers. Run two approved targets against the same cases. Inspect failures and compare cost.
4. Save a permitted agent run as a regression case. Review the redacted case before adding it to a benchmark.
5. Publish approved results on the model and benchmark pages. Keep restricted inputs and outputs private.
6. Disable upstream synchronization. Retrieve the same verified bytes without contacting the upstream host.

## Delivery order and acceptance gates

| Stage | Work | Gate before proceeding |
| --- | --- | --- |
| H0 Inventory | Trace entities, services, access rules, routes, LFS limits and evaluation permissions. Capture current code and import journeys. | Record baseline tests and supported formats. Resolve route collisions. Review every proposed field against current schemas. |
| H1 Navigation and cards | Consolidate search. Add type filters, card templates, repository tabs, mobile navigation and sign-in return paths. | Find a model and dataset by keyboard. Open old code links. Hide restricted results and counts. |
| H2 Storage and import | Add Hub source selection, revision selection, size and rights checks, verified payload transfer, resume and opt-in sync. | Import sharded weights and tabular files. Retry an interruption. Disable sync. Verify hashes offline. |
| H3 Access and clients | Add gated access, pinned downloads, model and dataset metadata, client examples and model catalog integration. | Fetch private and public snapshots with tested clients. Deny revoked access. Load one compatible model from Smithy. |
| H4 Viewer and quality | Preview CSV, JSONL and Parquet. Add split selection, streaming, quality reports and links to affected rows. | Inspect a large dataset within a fixed memory budget. Detect seeded defects. Label partial scans. |
| H5 Evaluations | Map cases to existing datasets. Run model and agent experiments. Compare results. Publish reviewed benchmark scores. | Reproduce a pinned run. Trace both pages to one result. Suppress incompatible comparisons and private details. |
| H6 Automation | Add opt-in checks on commits, quality thresholds, evaluation budgets, lineage and regression reports. | Deduplicate events. Cancel a run. Block a protected merge on a required failed check. |
| H7 Optional compute | Add an inference playground, managed endpoints, isolated demo apps and training jobs in that order. | Demonstrate quota enforcement, isolation, cancellation, checkpoint recovery and removal of idle resources. |

H1 and storage work can start after H0. H3 and H4 require verified H2 artifacts.
H5 requires H3 and H4. H6 requires H5. Schedule H7 separately after a capacity and isolation review.

**First release** covers H0 through H2 and public pinned downloads from H3. Ship behind capability checks.
Include bounded CSV and JSON Lines inspection. Pilot one public benchmark with existing authorized operators.
Defer gated downloads, private evaluations, Parquet processing and result publication until their independent gates pass.
Include one model, one tabular dataset and one reproducible benchmark in acceptance tests.
Defer full Hub API parity, chunk-level storage changes and general-purpose compute.

## Risks and release checks

| Risk | Required evidence |
| --- | --- |
| Git import copies pointers alone | Read every declared payload from local storage with upstream access disabled. |
| Storage, bandwidth or job costs grow without bounds | Enforce object, repository, worker and run budgets. Show estimates before transfer or execution. |
| Private data appears in previews, scores or search | Test anonymous, member, hidden, archived, gated, revoked and cross-site access across every read path. |
| Untrusted files or metadata execute code | Exercise malformed files, unsafe markup, redirects and unsupported serializers. Reject unsafe inputs. |
| Dataset changes invalidate comparisons | Pin revisions, split, mapping, scorer and settings. Show missing or changed inputs explicitly. |
| Automatic imports overwrite local work | Stop on divergence. Preserve local commits. Require explicit conflict resolution. |
| New screens disrupt code hosting | Run current repository, merge request, login, import and pipeline journeys in both themes and on mobile. |

## Rollout and recovery

1. Enable read-only discovery for maintainers. Rebuild the index twice and compare counts.
2. Enable private imports with quotas. Check transferred bytes, failures, retries and orphaned objects.
3. Enable downloads and previews. Measure first-page latency, peak worker memory and denied access.
4. Enable evaluations privately. Review redaction and reproducibility before public results.
5. Expand access per site. Track queue age, storage growth, evaluation cost and interrupted downloads.
6. On regression, disable the affected feature. Stop new work and cancel leases safely. Keep repositories, content and audit records.
7. Rebuild derived views from pinned sources. Resume only after the failing acceptance case passes.

Record actual test results and remaining limits in the implementation record after each stage.

See the [technical design](design-smithy-hub.md) for field mappings, service contracts and test cases.
