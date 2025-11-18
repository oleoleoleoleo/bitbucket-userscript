// ==UserScript==
// @name         bitbucket enhancer
// @namespace    oleoleoleoleo
// @version      1.0.0
// @description  add collapse/expand button for gitbucket PR comments and commits
// @author       oleoleoleoleo
// @include      http://*git*/*
// @icon         data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(function () {
  'use strict';

  // adjust line 7 to match your bitbucket server url
  // ctrl f '//=' to navigate 'sections'

  // uncomment these if pasting directly on console
  //   const GM_getValue = () => {}
  //   const GM_setValue = () => {}

  //= config
  const attributes = {
    commentId: 'data-comment-id',
    hidden: 'hidden-in-place',
    newRepliesCount: 'data-count',
    tamperedWith: 'tampered-with',
  };

  const classNames = {
    button: 'custom-button',
    floating: 'floating-body',
    floatingRoot: 'floating-root',
    collapsed: 'is-collapsed',
    expanded: 'is-expanded',
    // theirs
    commentContainer: 'commented-activity',
    commentWrapper: 'comment',
  };

  const selectors = {
    tamperedWith: `[${attributes.tamperedWith}]`,
    tamperableRoot: '.activities',
    floatingRoot: `.${classNames.floatingRoot}`,
    activityContent: '.activity-content',
    userAvatar: '.user-avatar',
    commentCount: '.comment-with-replies',
    header: '.branch-from-to',
    comments: {
      container: `.${classNames.commentContainer}`,
      commentWithId: `[${attributes.commentId}]`,
      pullRequestComment: '.pull-request-comment',
      commentHeader: '.comment-header',
      fileCommentWrapper: '.file-comment',
    },
    commits: {
      container: '.rescoped-activity',
      body: '.commits-table-wrapper',
      commitLink: 'a[href*="/commits/"]',
    },
  };

  const labels = {
    comments: 'Comments',
    commits: 'Commits',
    doneCheckbox: ' Done ',
  };

  const tamperConfig = {
    pullRequestUrlMatcher: new RegExp(/\/pull-requests\/[^/]+\/overview/),
    hideDelay: 50,
    floatingRoot: null, // initialized in setupFloatingRoot
  };

  const state = new Map();

  const Continue = Symbol('continue');

  //= __main__
  function tamper() {
    const pullRequestId = getPullRequestId();
    const allTamperables = document
      .querySelector(selectors.tamperableRoot)
      .querySelectorAll(
        `${selectors.comments.container}, ${selectors.commits.container}`
      );

    for (const container of allTamperables) {
      try {
        const isComment = container.classList.contains(
          classNames.commentContainer
        );
        const [id, hideableElement, appendableElement] = isComment
          ? initComment(container, pullRequestId)
          : initCommit(container);
        const button = createButton(id, isComment);
        const placeholder = document.createComment('placeholder');
        const [mouseenterCallback, mouseleaveCallback] = getCallbacks(id);

        state.set(id, {
          isComment,
          elements: {
            appendableElement,
            hideableElement,
            container,
            button,
            placeholder,
            floating: null,
          },
          state: {
            isInOriginalState: isComment,
            mouseenterCallback,
            mouseleaveCallback,
            hideTimer: null,
          },
        });

        isComment ? postInitComment(id) : postInitCommit(id);
        container.setAttribute(attributes.tamperedWith, 'true');
      } catch (err) {
        if (err === Continue) {
          continue;
        }
        console.error(err);
      }
    }
  }

  //= init functions
  function initComment(container, pullRequestId) {
    const commentId = container
      .querySelector(selectors.comments.commentWithId)
      ?.getAttribute(attributes.commentId);
    const id = `${pullRequestId}-${commentId}`;

    if (!commentId || state.has(id)) {
      throw Continue;
    }

    let hideableElement, appendableElement;

    const pullRequestCommentWrapper = container.querySelector(
      selectors.comments.pullRequestComment
    );

    if (pullRequestCommentWrapper) {
      // this is the somewhat tricky one, we clone the header and place it separately,
      // hide the original, so we can manipulate the whole wrapper
      const originalHeader = container.querySelector(
        selectors.comments.commentHeader
      );
      const clonedHeader = originalHeader.cloneNode(true);

      originalHeader.setAttribute(attributes.hidden, 'true');

      const headerWrapper = document.createElement('div');
      headerWrapper.className = classNames.commentWrapper;
      headerWrapper.appendChild(clonedHeader);

      container.insertBefore(headerWrapper, container.firstChild);

      hideableElement = pullRequestCommentWrapper;

      appendableElement = clonedHeader.firstChild;
    } else {
      const userAvatar = container.querySelector(selectors.userAvatar);
      hideableElement = container.querySelector(
        selectors.comments.fileCommentWrapper
      );
      appendableElement = userAvatar?.parentElement;
    }

    if (!hideableElement || !appendableElement) {
      throw Continue;
    }

    hideableElement.onclick = () => clearNewCommentsAndUpdateMetadata(id);

    return [id, hideableElement, appendableElement];
  }

  function postInitComment(id) {
    const { container, appendableElement, button } = state.get(id).elements;
    const commentMeta = getCommentMetadata(id, container);
    const checkbox = createCheckbox(id, commentMeta.done);

    if (commentMeta.done) {
      hideAndEnableHover(id);
    }

    const currentCount = getCommentCount(container);
    if (commentMeta.commentCount < currentCount) {
      setNewCommentsIndicator(id, currentCount - commentMeta.commentCount);
    }

    appendableElement.children[1].insertAdjacentElement('afterEnd', checkbox);
    appendableElement.children[1].insertAdjacentElement('afterEnd', button);
  }

  function initCommit(container) {
    const activityContent = container.querySelector(selectors.activityContent);
    const commitBody = container.querySelector(selectors.commits.body);
    const commitLink = container.querySelector(selectors.commits.commitLink);
    const id = extractCommitId(commitLink?.href);

    if (!id || state.has(id) || !activityContent || !commitBody) {
      throw Continue;
    }

    return [id, commitBody, activityContent];
  }

  function postInitCommit(id) {
    const { appendableElement, button } = state.get(id).elements;
    appendableElement.appendChild(button);
    // commits start hidden
    hideAndEnableHover(id);
  }

  //= styles and DOM setup
  function addStyleSheet() {
    const style = document.createElement('style');
    style.textContent = `
    .${classNames.floating} {
        position: absolute;
        z-index: 999999;
        width: 95vw;
        max-height: 70vh;
        overflow-x: hidden;
        overflow-y: auto;
        box-shadow: 0 6px 18px rgba(0,0,0,0.3);
        background: white;
        left: 2vw;
        padding: 10px;
        border: 1px solid black;
        border-radius: 10px;
    }

    .${classNames.button} {
        position: relative;
        display: flex;
        flex-direction: row;
        justify-content: space-evenly;
        align-items: center;
        min-width: 70px;
        box-sizing: border-box;
        background-color: rgba(0,0,0,0.2);
        border: 1px solid black;
        border-radius: 5px;
        padding: 2px 5px;
        margin-left: 10px;
        cursor: pointer;
        z-index: 2;
    }

    .${classNames.button}.${classNames.expanded}::after {
        content: '⯅';
        margin-left: 5px;
    }

    .${classNames.button}.${classNames.collapsed}::after {
        content: '⯆';
        margin-left: 5px;
    }

    .${classNames.button} * {
        cursor: pointer !important;
    }

    .${classNames.button}:hover {
        box-shadow: 0 6px 18px rgba(0,0,0,0.3);
        background-color: rgba(0,0,0,0.3);
    }

    .${classNames.button}[${attributes.newRepliesCount}]::before {
        content: attr(${attributes.newRepliesCount});
        position: absolute;
        top: -12px;
        right: -10px;
        background: red;
        color: white;
        font-size: 10px;
        font-weight: bold;
        line-height: 1;
        padding: 1px 3px;
        border-radius: 999px;
        min-width: 16px;
        height: 16px;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    [${attributes.hidden}] {
        display: none !important;
    }
  `;

    document.head.appendChild(style);
  }

  function setupFloatingRoot() {
    tamperConfig.floatingRoot = document.createElement('div');
    tamperConfig.floatingRoot.className = classNames.floatingRoot;
    tamperConfig.floatingRoot.style.width = '100vw';
    document.body.appendChild(tamperConfig.floatingRoot);
  }

  //= utils
  function shouldIgnoreMutation(mutation) {
    for (const node of [...mutation.addedNodes, ...mutation.removedNodes]) {
      if (node.nodeType === Node.COMMENT_NODE) {
        return true;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) {
        continue;
      }

      if (
        !node.closest(selectors.tamperableRoot) ||
        node.closest(selectors.tamperedWith) ||
        node.closest(selectors.floatingRoot)
      ) {
        return true;
      }
    }

    return false;
  }

  function isCorrectUrl() {
    return tamperConfig.pullRequestUrlMatcher.test(location.href);
  }

  function extractCommitId(href) {
    if (!href) {
      return null;
    }
    const parts = href.split('/');
    return parts[parts.length - 1] || null;
  }

  function getCommentCount(commentElement) {
    return Array.from(commentElement.querySelectorAll(selectors.commentCount))
      .length;
  }

  function getPullRequestId() {
    return document
      .querySelector(selectors.header)
      .textContent.replace(/[^A-Z0-9|-]/gi, '');
  }

  function isHidden(id) {
    const entry = state.get(id);
    return entry ? !entry.state.isInOriginalState : false;
  }

  //= comments storage functions
  function getCommentMetadata(commentId, commentElement) {
    const existing = GM_getValue(commentId, null);

    if (existing) {
      return existing;
    }

    const metaObj = {
      done: false,
      commentCount: getCommentCount(commentElement),
    };

    saveCommentMetadata(commentId, metaObj);

    return metaObj;
  }

  function saveCommentMetadata(commentId, metadata) {
    GM_setValue(commentId, metadata);
  }

  //= element creators
  function createButton(id, isComment) {
    const button = document.createElement('div');
    button.classList.add(classNames.button);
    button.innerText = isComment ? labels.comments : labels.commits;

    if (isComment) {
      // comments start visible, commits hidden
      button.classList.add(classNames.expanded);
    } else {
      button.classList.add(classNames.collapsed);
    }

    button.onclick = () => handleButtonClick(id);

    return button;
  }

  function createCheckbox(commentId, isDone) {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = `done-checkbox-${commentId}`;
    checkbox.checked = isDone;

    checkbox.addEventListener('change', () => {
      const entry = state.get(commentId);
      const { container } = entry.elements;

      saveCommentMetadata(commentId, {
        done: checkbox.checked,
        commentCount: getCommentCount(container),
      });
    });

    const label = document.createElement('label');
    label.classList.add(classNames.button);
    label.innerText = labels.doneCheckbox;
    label.appendChild(checkbox);
    return label;
  }

  //= core functions
  function getCallbacks(id) {
    const mouseenterCallback = () => {
      const entry = state.get(id);
      entry.state.hideTimer = cancelHide(entry.state.hideTimer);
      showFloating(id);
    };

    const mouseleaveCallback = () => scheduleHide(id);

    return [mouseenterCallback, mouseleaveCallback];
  }

  function clearNewCommentsAndUpdateMetadata(id) {
    const entry = state.get(id);

    if (entry.isComment) {
      const { container, button } = entry.elements;
      button.removeAttribute(attributes.newRepliesCount);

      setTimeout(() => {
        // in case we just replied to a comment, settimeout so we
        // capture correct comment count once DOM updated
        const currentCount = getCommentCount(container);
        const currentMeta = getCommentMetadata(id, container);
        saveCommentMetadata(id, {
          ...currentMeta,
          commentCount: currentCount,
        });
      }, 100);
    }
  }

  function setNewCommentsIndicator(commentId, newCommentsCount) {
    const { button } = state.get(commentId).elements;

    if (newCommentsCount > 0) {
      button.setAttribute(attributes.newRepliesCount, String(newCommentsCount));
    } else {
      button.removeAttribute(attributes.newRepliesCount);
    }
  }

  function setHidden(element, hidden) {
    if (hidden) {
      element.setAttribute(attributes.hidden, 'true');
    } else {
      element.removeAttribute(attributes.hidden);
    }
  }

  function cancelHide(hideTimer) {
    if (hideTimer) {
      clearTimeout(hideTimer);
      return null;
    }
    return hideTimer;
  }

  function positionFloater(floatingEl, titleEl) {
    const rect = titleEl.getBoundingClientRect();
    const scrollY = window.scrollY || window.pageYOffset;

    // default position: below the title
    let top = rect.bottom + scrollY + 6;

    // temporarily append (visibility hidden) to measure
    floatingEl.style.visibility = 'hidden';
    document.body.appendChild(floatingEl);
    const fRect = floatingEl.getBoundingClientRect();

    // if not enough space below, try placing above
    if (top + fRect.height > scrollY + window.innerHeight) {
      const altTop = rect.top + scrollY - fRect.height - 6;
      if (altTop > scrollY) {
        top = altTop;
      }
    }

    floatingEl.style.top = Math.round(top) + 'px';
    floatingEl.style.visibility = 'visible';
  }

  function showFloating(id) {
    const entry = state.get(id);
    const { hideTimer } = entry.state;
    const { hideableElement, container, placeholder, appendableElement } =
      entry.elements;

    // if already floating and visible, cancel any hide timer
    if (entry.elements.floating?.parentNode) {
      if (hideTimer) {
        entry.state.hideTimer = cancelHide(hideTimer);
      }
      return;
    }

    if (hideableElement.parentNode === container && !placeholder.parentNode) {
      container.insertBefore(placeholder, hideableElement);
    }

    hideableElement.removeAttribute(attributes.hidden);

    const floating = document.createElement('div');
    floating.classList.add(classNames.floating);
    floating.appendChild(hideableElement);

    positionFloater(floating, appendableElement);
    tamperConfig.floatingRoot.appendChild(floating);

    entry.elements.floating = floating;
    entry.elements.floatingWrapper = hideableElement;

    floating.addEventListener('mouseenter', () => {
      const entry = state.get(id);
      entry.state.hideTimer = cancelHide(entry.state.hideTimer);
    });
    floating.addEventListener('mouseleave', () => scheduleHide(id));
  }

  function hideFloatingNow(id) {
    const entry = state.get(id);

    if (!entry.elements.floating) {
      return;
    }

    const { floating, placeholder, container, floatingWrapper } =
      entry.elements;

    container.replaceChild(floatingWrapper, placeholder);

    floatingWrapper.setAttribute(attributes.hidden, 'true');

    if (floating.parentNode) {
      floating.parentNode.removeChild(floating);
    }
    entry.elements.floating = null;
    entry.elements.floatingWrapper = null;
  }

  function scheduleHide(id) {
    const entry = state.get(id);

    if (entry.state.hideTimer) {
      clearTimeout(entry.state.hideTimer);
    }
    entry.state.hideTimer = setTimeout(() => {
      const e = state.get(id);
      e.state.hideTimer = null;
      hideFloatingNow(id);
    }, tamperConfig.hideDelay);
  }

  function restoreToOriginal(id) {
    const entry = state.get(id);
    const { mouseenterCallback, mouseleaveCallback } = entry.state;
    const { hideableElement, button, container } = entry.elements;

    setHidden(hideableElement, false);

    hideableElement.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
    });

    button.removeEventListener('mouseenter', mouseenterCallback);
    button.removeEventListener('mouseleave', mouseleaveCallback);
    button.classList.remove(classNames.collapsed);
    button.classList.add(classNames.expanded);
    entry.state.isInOriginalState = true;
  }

  function hideAndEnableHover(id) {
    const entry = state.get(id);
    const { mouseenterCallback, mouseleaveCallback } = entry.state;
    const { hideableElement, button } = entry.elements;

    setHidden(hideableElement, true);
    button.addEventListener('mouseenter', mouseenterCallback);
    button.addEventListener('mouseleave', mouseleaveCallback);
    button.classList.remove(classNames.expanded);
    button.classList.add(classNames.collapsed);
    entry.state.isInOriginalState = false;
  }

  function handleButtonClick(id) {
    clearNewCommentsAndUpdateMetadata(id);
    if (isHidden(id)) {
      hideFloatingNow(id);
      restoreToOriginal(id);
    } else {
      hideAndEnableHover(id);
    }
  }

  //= observer and setup
  const observer = new MutationObserver((mutations) => {
    if (isCorrectUrl()) {
      // do nothing if not on pull request overview page
      for (const mutation of mutations) {
        if (mutation.type === 'childList' && !shouldIgnoreMutation(mutation)) {
          tamper();
        }
      }
    }
  });

  setupFloatingRoot();
  addStyleSheet();

  if (isCorrectUrl()) {
    tamper();
  }

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
})();
