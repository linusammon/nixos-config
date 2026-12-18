let
  paneNav = {
    "ctrl-h" = "workspace::ActivatePaneLeft";
    "ctrl-j" = "workspace::ActivatePaneDown";
    "ctrl-k" = "workspace::ActivatePaneUp";
    "ctrl-l" = "workspace::ActivatePaneRight";
  };

  resize = {
    "alt-h" = "vim::ResizePaneLeft";
    "alt-l" = "vim::ResizePaneRight";
    "alt-j" = "vim::ResizePaneDown";
    "alt-k" = "vim::ResizePaneUp";
    "alt-shift-l" = [
      "workspace::IncreaseActiveDockSize"
      { px = 0; }
    ];
    "alt-shift-h" = [
      "workspace::DecreaseActiveDockSize"
      { px = 0; }
    ];
  };

  leader = paneNav // resize // {
    "space f" = "file_finder::Toggle";
    "space b" = "tab_switcher::Toggle";
    "space /" = "pane::DeploySearch";
    "space e" = "project_panel::ToggleFocus";
    "space t" = "terminal_panel::ToggleFocus";
    "space g" = "git_panel::ToggleFocus";
    "space d" = "diagnostics::Deploy";
    "space ?" = "command_palette::Toggle";
    "space p" = "projects::OpenRecent";
    "space i" = "agent::ToggleFocus";
    "space I" = "multi_workspace::ToggleWorkspaceSidebar";
    "space n" = "agent::NewThread";

    "space w v" = "pane::SplitVertical";
    "space w s" = "pane::SplitHorizontal";
    "space w n" = "workspace::NewFileSplitHorizontal";
    "space w h" = "workspace::ActivatePaneLeft";
    "space w j" = "workspace::ActivatePaneDown";
    "space w k" = "workspace::ActivatePaneUp";
    "space w l" = "workspace::ActivatePaneRight";
    "space w w" = "workspace::ActivateNextPane";
    "space w H" = "workspace::MovePaneLeft";
    "space w J" = "workspace::MovePaneDown";
    "space w K" = "workspace::MovePaneUp";
    "space w L" = "workspace::MovePaneRight";
    "space w x" = "workspace::SwapPaneAdjacent";
    "space w r h" = "vim::ResizePaneLeft";
    "space w r l" = "vim::ResizePaneRight";
    "space w r j" = "vim::ResizePaneDown";
    "space w r k" = "vim::ResizePaneUp";
    "space w r m" = "vim::MaximizePane";
    "space w r 0" = "vim::ResetPaneSizes";
    "space w r L" = [
      "workspace::IncreaseActiveDockSize"
      { px = 0; }
    ];
    "space w r H" = [
      "workspace::DecreaseActiveDockSize"
      { px = 0; }
    ];
    "space w r R" = "workspace::ResetActiveDockSize";
    "space w z" = "workspace::ToggleZoom";
    "space w q" = "pane::CloseActiveItem";
    "space w o" = "workspace::CloseInactiveTabsAndPanes";
  };
in
[
  {
    context = "Workspace";
    bindings = paneNav // resize;
  }
  {
    context = "EmptyPane";
    bindings = leader // {
      ":" = "command_palette::Toggle";
    };
  }
  {
    context = "Editor && VimControl && !VimWaiting && !menu";
    bindings = leader // {
      "space s" = "outline::Toggle";
      "space S" = "project_symbols::Toggle";
      "space a" = "editor::ToggleCodeActions";
      "space r" = "editor::Rename";
      "space k" = "editor::Hover";
      "space W" = "workspace::Save";
      "space q" = "pane::CloseActiveItem";
      "g n" = "pane::ActivateNextItem";
      "g p" = "pane::ActivatePreviousItem";
    };
  }
  {
    context = "Editor && mode == full";
    bindings."ctrl-." = "pane::CloseActiveItem";
  }
  {
    context = "ProjectPanel && not_editing";
    bindings = paneNav // {
      "j" = "menu::SelectNext";
      "k" = "menu::SelectPrevious";
      "h" = "project_panel::CollapseSelectedEntry";
      "l" = "project_panel::ExpandSelectedEntry";
      "a" = "project_panel::NewFile";
      "A" = "project_panel::NewDirectory";
      "r" = "project_panel::Rename";
      "d" = "project_panel::Delete";
      "y" = "project_panel::Copy";
      "x" = "project_panel::Cut";
      "p" = "project_panel::Paste";
      "/" = "project_panel::NewSearchInDirectory";
      "space e" = "project_panel::ToggleFocus";
      "ctrl-." = "workspace::ToggleLeftDock";
    };
  }
  {
    context = "GitPanel && ChangesList && !GitBranchSelector && !GitRepositorySelector";
    bindings = paneNav // {
      "j" = "git_panel::NextEntry";
      "k" = "git_panel::PreviousEntry";
      "h" = "git_panel::CollapseSelectedEntry";
      "l" = "git_panel::ExpandSelectedEntry";
      "enter" = "menu::Confirm";
      "s" = "git::ToggleStaged";
      "a" = "git::StageAll";
      "A" = "git::UnstageAll";
      "c" = "git_panel::FocusEditor";
      "d" = [
        "git::RestoreFile"
        { skip_prompt = false; }
      ];
      "f" = "git::Fetch";
      "p" = "git::Pull";
      "P" = "git::Push";
      "space g" = "git_panel::ToggleFocus";
      "ctrl-." = "workspace::ToggleLeftDock";
    };
  }
  {
    context = "ThreadsSidebar && not_searching";
    bindings = paneNav // {
      "j" = "menu::SelectNext";
      "k" = "menu::SelectPrevious";
      "h" = "menu::SelectParent";
      "l" = "menu::SelectChild";
      "enter" = "menu::Confirm";
      "n" = "agents_sidebar::NewThreadInGroup";
      "/" = "agents_sidebar::FocusSidebarFilter";
      "g" = "agents_sidebar::ToggleThreadHistory";
      "r" = "agent::RenameSelectedThread";
      "x" = "agent::ArchiveSelectedThread";
      "d" = "agent::RemoveSelectedThread";
      "space I" = "multi_workspace::ToggleWorkspaceSidebar";
      "ctrl-h" = "multi_workspace::FocusWorkspaceSidebar";
      "ctrl-." = "multi_workspace::ToggleWorkspaceSidebar";
    };
  }
  {
    context = "AcpThread || ThreadHistory || ThreadsArchiveView";
    bindings."ctrl-." = "workspace::ToggleRightDock";
  }
  {
    context = "AcpThread > Editor";
    bindings."ctrl-." = "workspace::ToggleRightDock";
    bindings."ctrl-l" = "multi_workspace::FocusWorkspaceSidebar";
  }
  {
    context = "AgentPanel";
    bindings = paneNav // {
      "ctrl-o" = "agents_sidebar::ToggleThreadSwitcher";
      "ctrl-l" = "multi_workspace::FocusWorkspaceSidebar";
      "ctrl-." = "workspace::ToggleRightDock";
    };
  }
  {
    context = "Terminal";
    bindings = paneNav // {
      "ctrl-shift-j" = "terminal::ScrollLineDown";
      "ctrl-shift-k" = "terminal::ScrollLineUp";
      "ctrl-shift-d" = "terminal::ScrollPageDown";
      "ctrl-shift-u" = "terminal::ScrollPageUp";
      "ctrl-shift-g" = "terminal::ScrollToBottom";
      "ctrl-shift-space" = "terminal::ToggleViMode";
      "ctrl-." = "workspace::ToggleBottomDock";
    };
  }
]
