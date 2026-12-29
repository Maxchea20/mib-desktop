// The longest wait for each step. It goes on the moment the box appears, so this only matters on slow internet.
const COMPOSER_OPEN_TIMEOUT = 45000;
const COMPOSER_FIND_TIMEOUT = 45000;
// On a page with neither "Write something..." nor "Sell Something", try the Discussion tab after this long.
const DISCUSSION_FALLBACK_MS = 10000;
const POLL_INTERVAL_MS = 500;
// Facebook ignores a click made before the page is ready. No post window after this long: click again.
const CLICK_AGAIN_MS = 5000;

function isCommentLikeEditor(
  ariaLabel,
  ariaPlaceholder
) {
  const label =
    `${ariaLabel || ""} ${ariaPlaceholder || ""}`
      .toLowerCase();

  return (
    label.includes("comment") ||
    label.includes("answer as") ||
    label.includes("reply")
  );
}

async function isUsablePostEditor(
  editor
) {
  if (
    !(await editor
      .isVisible()
      .catch(() => false))
  ) {
    return false;
  }

  const ariaLabel =
    await editor
      .getAttribute("aria-label")
      .catch(() => "");

  const ariaPlaceholder =
    await editor
      .getAttribute("aria-placeholder")
      .catch(() => "");

  if (
    isCommentLikeEditor(
      ariaLabel,
      ariaPlaceholder
    )
  ) {
    return false;
  }

  return true;
}

async function findPostEditor(
  page,
  {
    openTimeoutMs = COMPOSER_OPEN_TIMEOUT,
    clickAgainMs = CLICK_AGAIN_MS,
  } = {}
) {
  const startTime = Date.now();
  let lastClick = startTime;

  while (
    Date.now() - startTime <
    openTimeoutMs
  ) {
    // The first click can be lost while the page is still loading. Click again, but only
    // while no window is open: a window that is still loading is left alone.
    if (Date.now() - lastClick >= clickAgainMs) {
      lastClick = Date.now();

      if (!(await firstVisible(page.locator('[role="dialog"]')))) {
        const box = await firstVisible(
          page.getByText("Write something...", { exact: true })
        );

        if (box) {
          console.log('The post window did not open. Clicking "Write something..." again...');
          await box.click({ timeout: 5000 }).catch(() => {});
        }
      }
    }

    // -----------------------------------------
    // 1. Exact Facebook Create Post editor
    // -----------------------------------------

    const postEditors =
      page.locator(
        '[aria-placeholder*="Create a public post"]'
      );

    const postEditorCount =
      await postEditors.count();

    for (
      let i = 0;
      i < postEditorCount;
      i++
    ) {
      const editor =
        postEditors.nth(i);

      if (
        await isUsablePostEditor(
          editor
        )
      ) {
        console.log(
          "✅ Facebook post editor found."
        );

        return editor;
      }
    }

    // -----------------------------------------
    // 2. Dialog-scoped contenteditable
    // -----------------------------------------
    // This is important because Facebook may
    // render the Create Post editor inside a
    // dialog before the aria-placeholder is
    // fully populated.
    // -----------------------------------------

    const dialogs =
      page.locator(
        '[role="dialog"]'
      );

    const dialogCount =
      await dialogs.count();

    for (
      let i = 0;
      i < dialogCount;
      i++
    ) {
      const dialog =
        dialogs.nth(i);

      if (
        !(await dialog
          .isVisible()
          .catch(() => false))
      ) {
        continue;
      }

      const dialogEditors =
        dialog.locator(
          '[contenteditable="true"]'
        );

      const count =
        await dialogEditors.count();

      for (
        let j = 0;
        j < count;
        j++
      ) {
        const editor =
          dialogEditors.nth(j);

        if (
          await isUsablePostEditor(
            editor
          )
        ) {
          console.log(
            "✅ Facebook post editor found inside Create Post dialog."
          );

          return editor;
        }
      }
    }

    // -----------------------------------------
    // 3. Global contenteditable + textbox
    // -----------------------------------------

    const editors =
      page.locator(
        '[contenteditable="true"][role="textbox"]'
      );

    const editorCount =
      await editors.count();

    for (
      let i = 0;
      i < editorCount;
      i++
    ) {
      const editor =
        editors.nth(i);

      if (
        await isUsablePostEditor(
          editor
        )
      ) {
        console.log(
          "✅ Facebook post editor found through textbox fallback."
        );

        return editor;
      }
    }

    // -----------------------------------------
    // 4. Last-resort visible contenteditable
    // -----------------------------------------

    const visibleEditors =
      page.locator(
        '[contenteditable="true"]'
      );

    const visibleCount =
      await visibleEditors.count();

    for (
      let i = 0;
      i < visibleCount;
      i++
    ) {
      const editor =
        visibleEditors.nth(i);

      if (
        await isUsablePostEditor(
          editor
        )
      ) {
        console.log(
          "✅ Facebook post editor found through visible contenteditable fallback."
        );

        return editor;
      }
    }

    await page.waitForTimeout(
      POLL_INTERVAL_MS
    );
  }

  return null;
}

/** The first visible element of a locator, or null. */
async function firstVisible(locator) {
  const count = await locator.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const element = locator.nth(i);
    if (await element.isVisible().catch(() => false)) return element;
  }
  return null;
}

/**
 * Wait for the group's "Write something..." box and return it, or null if it never appears.
 *
 * Some groups open on their "Buy and Sell" tab, which only has "Sell Something" (a different form,
 * never used here). There the Discussion tab is opened first: that is where "Write something..." is.
 */
export async function findWriteSomething(
  page,
  {
    timeoutMs = COMPOSER_FIND_TIMEOUT,
    fallbackMs = DISCUSSION_FALLBACK_MS,
    pollMs = POLL_INTERVAL_MS,
  } = {}
) {
  const writeBox = page.getByText("Write something...", { exact: true });
  const sellButton = page.getByText("Sell Something", { exact: true });
  const discussionTab = page.getByRole("tab", { name: "Discussion", exact: true });

  const startTime = Date.now();
  let deadline = startTime + timeoutMs;
  let discussionOpened = false;

  while (Date.now() < deadline) {
    const box = await firstVisible(writeBox);
    if (box) return box;

    if (!discussionOpened) {
      const onBuyAndSell = (await firstVisible(sellButton)) !== null;

      if (onBuyAndSell || Date.now() - startTime >= fallbackMs) {
        const tab = await firstVisible(discussionTab);
        const selected = tab ? await tab.getAttribute("aria-selected").catch(() => null) : null;

        if (tab && selected !== "true") {
          console.log("This group opened on another tab. Opening Discussion...");
          const clicked = await tab.click({ timeout: 5000 }).then(() => true, () => false);

          if (clicked) {
            discussionOpened = true;
            deadline = Date.now() + timeoutMs; // the new tab gets the full wait too
          }
        }
      }
    }

    await page.waitForTimeout(pollMs);
  }

  return null;
}

export async function openGroupComposer(
  page,
  options = {}
) {
  console.log(
    'Looking for "Write something..." composer...'
  );

  const writeSomething =
    await findWriteSomething(page, options);

  if (!writeSomething) {
    console.log(
      '"Write something..." did not appear.'
    );

    return null;
  }

  console.log(
    '"Write something..." found. Opening composer...'
  );

  await writeSomething.click();

  console.log(
    'Clicked "Write something...". Waiting for the post window...'
  );

  // Give Facebook's modal/editor a moment
  // to finish rendering before polling.
  await page.waitForTimeout(
    1000
  );

  const editor =
    await findPostEditor(page, options);

  if (!editor) {
    console.log(
      "Post editor did not appear."
    );
  }

  return editor;
}

export async function fillGroupComposer(
  composer,
  message
) {
  console.log(
    "Clicking post textbox..."
  );

  await composer.click();

  await composer.fill(
    message
  );

  console.log(
    "✅ Message entered into post composer."
  );
}