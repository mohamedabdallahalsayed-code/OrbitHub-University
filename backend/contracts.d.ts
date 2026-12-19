export interface RepoRef {
  owner: string;
  repo: string;
}
export interface ApiFailure {
  error: {
    code: string;
    message: string;
    details?: {
      source: 'github' | 'application';
      kind?: 'primary' | 'secondary' | 'unknown' | 'internal';
      authenticated: boolean;
      authSource?: 'anonymous' | 'browser-token' | 'server-token' | 'session' | 'server' | 'token';
      limit?: number | null;
      remaining?: number | null;
      used?: number | null;
      resetAt?: number | null;
      retryAfter?: number | null;
      resource?: string | null;
      tokenHelpful?: boolean;
      cooldown?: boolean;
    };
  };
}
export interface IdentityResult {
  languages: Array<{ name: string; count: number; percent: number }>;
  primary: string | null;
  direction: string | null;
  observations: number;
  checklist: Array<{ item: string; passed: boolean | null; suggestion: string }>;
}
export type LinkChange = { from: string; to: string } | { add: string };
export type PreviewOperation =
  | { type: 'create'; path: string; content: string }
  | { type: 'move'; path: string; from: string; sha: string; mode: string; reason: string; changes?: LinkChange[] }
  | { type: 'delete'; path: string; sha: string; mode: string; reason: string }
  | { type: 'update'; path: string; sha: string; mode: string; changes?: LinkChange[]; preview?: string };
export interface BranchPlan extends RepoRef {
  id: string;
  base: string;
  sha: string;
  branch: string;
  operations: PreviewOperation[];
  commitMessage: string;
  pullRequest: true;
  pullRequestDetails: { title: string; body: string };
  expires: number;
  inspection: {
    counts: Record<'sensitive' | 'generated' | 'code' | 'documentation' | 'other', number>;
    brokenLinks: string[];
    linksTruncated: boolean;
  };
  warnings: string[];
}
export interface BranchExecution extends RepoRef {
  planId: string;
  confirm: 'CREATE BRANCH AND PR';
}
export interface BranchRollback extends RepoRef {
  branch: string;
  confirm: 'REVIEW ORBITHUB BRANCH';
}
export interface BranchInspection {
  sha: string;
  candidates: Array<{ type: 'move' | 'delete'; path: string; reason: string; destination: string | null }>;
  warnings: string[];
}
export interface SessionResult {
  configured: boolean;
  login: string | null;
  csrf: string | null;
  readOnly: boolean;
  installUrl: string | null;
}
export interface RepositoryAccess {
  repository: string;
  login: string;
  permissions: { contents: 'write'; pullRequests: 'write'; push: true };
  readOnly: boolean;
}
