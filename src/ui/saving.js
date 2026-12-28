/** What to tell someone about saving, in one place for the page and the dialogs. */

/**
 * What the button for the site's file says. The browser keeps every change by itself, so that
 * button is only about the file. A phone asks where to save it. A page that can neither write to
 * a file nor have that asked can only download one.
 * @param {string} fileState  as the workspace has it
 * @returns {'Save'|'Download'}
 */
export const saveLabel = (fileState) => (fileState === 'downloads' ? 'Download' : 'Save');

/**
 * @param {import('../store/workspace.js').Outcome} result
 * @param {object} [now]
 * @param {boolean} [now.unsaved]  the site has changes that are not in the file
 * @param {boolean} [now.asking]   it was the answer to the question about a changed file
 * @returns {{saved: boolean, text: string}}
 */
export function saveMessage({ outcome, name }, { unsaved = false, asking = false } = {}) {
  switch (outcome) {
    case 'saved':
      return {
        saved: true,
        text: unsaved
          ? `Saved ${name}. Changes you made while it was saving are not in it yet.`
          : `Saved ${name}`,
      };
    case 'downloaded':
      return { saved: true, text: `Downloaded ${name}. Keep it somewhere safe.` };
    // A phone does not tell what was done with it.
    case 'shared':
      return { saved: true, text: `Done. Keep ${name} somewhere safe.` };
    case 'again':
      return {
        saved: false,
        text: 'Nothing was saved yet. Press the button again to choose where to save.',
      };
    case 'refused':
      return {
        saved: false,
        text: `Nothing was saved, because the browser was not allowed to write to ${name}.`,
      };
    case 'original':
      return {
        saved: false,
        text: `${name} is the file that was changed elsewhere, so it was left as it was. Choose another name for your copy.`,
      };
    case 'changed':
      return {
        saved: false,
        text: asking
          ? `Nothing was saved, because ${name} was changed again in the meantime. Continue again to replace it as it is now.`
          : `${name} was not saved, because it was changed elsewhere.`,
      };
    default:
      return { saved: false, text: 'Nothing was saved.' };
  }
}

/**
 * What to ask before a site with unsaved changes gives way to another one, or to none.
 * @param {string} site
 * @param {'Save'|'Download'} keep  what the button for the file says
 */
export const unsavedQuestion = (site, keep) => ({
  title: `${keep} your changes first?`,
  text: `${site} has changes that are not in a file yet. This browser keeps one site at a time, so they would be lost.`,
  keep,
  lose: 'Discard changes',
});

/**
 * What to ask before it gives way when it was saved by a download, or handed to another app on a
 * phone. The browser does not tell whether the file has arrived, and the copy that it keeps
 * itself goes away with the site.
 * @param {string} name
 * @param {string} fileState  as the workspace has it
 */
export const arrivedQuestion = (name, fileState) => ({
  title: `Has ${name} arrived?`,
  text: `${
    fileState === 'shares'
      ? 'It was saved or sent with your changes in it. Look for it first, in Files or wherever you sent it.'
      : 'It was downloaded with your changes in it. Look for it in your downloads first.'
  } Once you go on, they are nowhere else.`,
  keep: 'Go on',
});

/**
 * Notice when a site is open in another tab too. All tabs share one working copy, and the last
 * one to change something wins, so from then on neither can count on it.
 * @param {ReturnType<import('../store/store.js').createStore>} store
 * @param {object} on
 * @param {() => void} on.heard  there is another tab. Called once
 * @param {(text: string) => void} on.tell  say so. Called once, in the tab that is being used
 * @param {Pick<BroadcastChannel, 'postMessage'|'addEventListener'>} [tabs]
 */
export function watchOtherTabs(store, { heard, tell }, tabs = new BroadcastChannel('sitegraph')) {
  let isHeard = false;
  let isTold = false;
  store.subscribe(() => store.doc && tabs.postMessage('changed'));
  tabs.addEventListener('message', ({ data }) => {
    if (!store.doc) return;
    if (!isHeard) heard();
    isHeard = true;
    if (data === 'changed') return tabs.postMessage('open here too');
    if (!isTold)
      tell(
        'SiteGraph is open in another tab too. This browser keeps the changes of one tab only, so save them to a file before you close one.',
      );
    isTold = true;
  });
}
