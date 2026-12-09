export class ListTabsTool {
  name = "list_tabs";

  async execute(args) {
    const tabIds = extractTabIds(args);

    if (tabIds.length === 0) {
      

      const allTabs = await chrome.tabs.query({});
      const tabs = await Promise.all(allTabs.map(async (tab) => {
        let groupTitle;
        if (chrome.tabGroups && tab.groupId >= 0) {
          try {
            groupTitle = (await chrome.tabGroups.get(tab.groupId)).title;
          } catch {}
        }
        return {
          tabId: tab.id,
          url: tab.url ?? "",
          title: tab.title ?? "",
          active: tab.active,
          groupTitle,
        };
      }));
      return { success: true, tabs };
    }

    const tabs = [];
    for (const id of tabIds) {
      try {
        const tab = await chrome.tabs.get(id);
        let groupTitle;
        if (chrome.tabGroups && tab.groupId >= 0) {
          try {
            groupTitle = (await chrome.tabGroups.get(tab.groupId)).title;
          } catch {}
        }
        tabs.push({
          tabId: tab.id,
          url: tab.url ?? "",
          title: tab.title ?? "",
          active: tab.active,
          groupTitle,
        });
      } catch {}
    }

    return { success: true, tabs };
  }
}

function extractTabIds(args) {
  const ids = args._tabIds;
  if (Array.isArray(ids) && ids.length > 0) return ids;
  const single = args._tabId;
  return single == null ? [] : [single];
}
