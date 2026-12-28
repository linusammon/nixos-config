{ lib, plugin }:
let
  perms =
    action: effect: resources:
    map (resource: { inherit action resource effect; }) resources;

  permissions =
    lib.concatMap (action: perms action "ask" [ "*" ]) [
      "shell"
      "webfetch"
      "external_directory"
    ]
    ++ perms "shell" "deny" [
      "git push *"
      "git -* push *"
    ];

  deny =
    actions:
    map (action: {
      inherit action;
      resource = "*";
      effect = "deny";
    }) actions;

  agents = {
    review = {
      description = "Read-only independent review of a finished change. Give it the requirements and the diff or file list, never the author's reasoning.";
      mode = "subagent";
      model = "github-copilot/gpt-6.3-astra#high";
      system = builtins.readFile ./agents/review.md;
      permissions = deny [
        "edit"
        "subagent"
      ];
    };
    verify = {
      description = "Read-only check of one claim or review finding. Give it the claim and its files, never the author's reasoning. Returns a verdict with file:line evidence.";
      mode = "subagent";
      model = "github-copilot/kimi-k3.1-pro#high";
      system = builtins.readFile ./agents/verify.md;
      permissions = deny [
        "edit"
        "subagent"
      ];
    };
  };

  commands = {
    commit = {
      description = "Propose commit message(s) for the current changes";
      template = "Load the `commit` skill and propose commit message(s) for the current changes. Follow the git rules: check `git status` and `git diff --staged` first, propose only, do not stage or commit. $ARGUMENTS";
    };
    review = {
      description = "Review code changes and report findings";
      template = "Load the `review` skill and review the target given in: $ARGUMENTS. If no target was given, review all uncommitted changes: `git diff`, `git diff --cached`, and untracked files from `git status --short`. If there are no uncommitted changes either, do not review anything: say the tree is clean and ask which target to review, offering the last commit, a file or directory, or a branch. Read the full files, not only the diff. Read-only: report findings and edit nothing.";
    };
  };
in
{
  "$schema" = "https://opencode.ai/config.json";
  instructions = [ "${./rules.md}" ];
  skills = [ "${./skills}" ];
  plugins = [ plugin ];
  inherit permissions agents commands;
}
