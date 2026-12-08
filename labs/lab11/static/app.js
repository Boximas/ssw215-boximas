const filterInput = document.getElementById('filter-input');
const projectCount = document.getElementById('project-count');
const createInput = document.getElementById('new-title');
const addProjectButton = document.getElementById('add-project-btn');
const smartNotesInput = document.getElementById('smart-notes');
const smartCreateButton = document.getElementById('smart-create-btn');
const smartStatus = document.getElementById('smart-status');
const githubImportForm = document.getElementById('github-import-form');
const githubImportStatus = document.getElementById('github-import-status');
const githubDraftPanel = document.getElementById('github-draft-panel');
const githubFeedback = document.getElementById('github-feedback');
const githubFeedbackButton = document.getElementById('github-feedback-btn');
const githubBlindFeedbackButton = document.getElementById('github-blind-feedback-btn');
const githubBlindPreview = document.getElementById('github-blind-preview');
const githubApproveButton = document.getElementById('github-approve-btn');

function getCards() {
  return Array.from(document.querySelectorAll('.card'));
}

function updateProjectCount() {
  const cards = getCards();
  const visibleCards = cards.filter((card) => !card.classList.contains('hidden'));
  const totalProjects = cards.length;
  const visibleProjects = visibleCards.length;

  if (projectCount) {
    projectCount.textContent = `Showing ${visibleProjects} of ${totalProjects} projects`;
  }

  const visibleTitles = visibleCards.map((card) => {
    const titleElement = card.querySelector('.card-title');
    return titleElement ? titleElement.textContent.trim() : card.textContent.trim();
  });

  console.log(visibleTitles);
}

function updateTrendingBadge(card, likes) {
  const badge = card.querySelector('.trending-badge');

  if (badge) {
    badge.classList.toggle('hidden', likes <= 10);
  }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function appendProjectCard(project) {
  const cardList = document.querySelector('.card-list');

  if (!cardList) {
    return;
  }

  const article = document.createElement('article');
  article.className = 'card';
  article.dataset.projectId = String(project.id);
  const authorName = project.author || '';
  const description = project.summary || project.description || '';
  const technologies = project.technologies
    ? `<p class="card-technologies">Technologies: ${escapeHtml(project.technologies)}</p>`
    : '';
  article.innerHTML = `
    <div class="card-header">
      <h3 class="card-title">${escapeHtml(project.title)}</h3>
      <span class="trending-badge hidden">Trending</span>
    </div>
    <p>${escapeHtml(description)}</p>
    ${technologies}
    <p class="card-author">by ${escapeHtml(authorName)}</p>
    <div class="card-actions">
      <button class="upvote-btn" type="button">Upvote</button>
      <span class="like-count">${project.likes}</span>
    </div>
  `;

  cardList.appendChild(article);
}

function showGitHubDraft(draft) {
  document.getElementById('github-draft-title').textContent = draft.title;
  document.getElementById('github-draft-summary').textContent = draft.summary;
  document.getElementById('github-draft-technologies').textContent = draft.technologies.join(', ');
  document.getElementById('github-draft-difficulty').textContent = draft.difficulty;
  githubDraftPanel.classList.remove('hidden');
}

function showGitHubBlindPreview(draft) {
  document.getElementById('github-blind-title').textContent = draft.title;
  document.getElementById('github-blind-summary').textContent = draft.summary;
  document.getElementById('github-blind-technologies').textContent = draft.technologies.join(', ');
  document.getElementById('github-blind-difficulty').textContent = draft.difficulty;
  githubBlindPreview.classList.remove('hidden');
}

async function postJson(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

function handleFilter() {
  const cards = getCards();
  const query = filterInput ? filterInput.value.trim().toLowerCase() : '';

  cards.forEach((card) => {
    const cardText = card.textContent.toLowerCase();
    const matches = !query || cardText.includes(query);
    card.classList.toggle('hidden', !matches);
  });

  updateProjectCount();
}

if (filterInput) {
  filterInput.addEventListener('input', handleFilter);
}

updateProjectCount();

if (addProjectButton) {
  addProjectButton.addEventListener('click', async () => {
    const title = createInput ? createInput.value : '';

    const response = await fetch('/api/projects', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title }),
    });

    if (!response.ok) {
      return;
    }

    const project = await response.json();
    appendProjectCard(project);

    if (createInput) {
      createInput.value = '';
    }

    handleFilter();
  });
}

if (smartCreateButton) {
  smartCreateButton.addEventListener('click', async () => {
    const notes = smartNotesInput ? smartNotesInput.value : '';
    smartStatus.textContent = '';
    smartCreateButton.disabled = true;

    try {
      const response = await fetch('/api/projects/smart', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ notes }),
      });

      if (!response.ok) {
        const error = await response.json();
        smartStatus.textContent = error.error || 'Could not create project.';
        return;
      }

      const project = await response.json();
      appendProjectCard(project);
      smartNotesInput.value = '';
      handleFilter();
    } catch (error) {
      console.error('Smart create request failed:', error);
      smartStatus.textContent = 'Could not reach the server. Please try again.';
    } finally {
      smartCreateButton.disabled = false;
    }
  });
}

if (githubImportForm) {
  githubImportForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    githubImportStatus.textContent = '';
    const owner = document.getElementById('repo-owner').value;
    const repo = document.getElementById('repo-name').value;

    try {
      const response = await postJson('/api/projects/git-start', { owner, repo });
      if (!response.ok) {
        const result = await response.json();
        githubImportStatus.textContent = result.error || 'Could not fetch a draft.';
        return;
      }

      const result = await response.json();
      githubDraftPanel.dataset.sessionId = result.session_id;
      githubBlindPreview.classList.add('hidden');
      showGitHubDraft(result.draft);
      githubImportStatus.textContent = '';
    } catch (error) {
      console.error('GitHub import request failed:', error);
      githubImportStatus.textContent = 'Could not reach the server. Please try again.';
    }
  });
}

if (githubFeedbackButton) {
  githubFeedbackButton.addEventListener('click', async () => {
    const sessionId = githubDraftPanel.dataset.sessionId;
    githubImportStatus.textContent = '';

    try {
      const response = await postJson('/api/projects/git-refine', {
        session_id: sessionId,
        feedback: githubFeedback.value,
      });
      if (!response.ok) {
        const result = await response.json();
        githubImportStatus.textContent = result.error || 'Could not update the draft.';
        return;
      }

      const result = await response.json();
      showGitHubDraft(result);
      githubFeedback.value = '';
    } catch (error) {
      console.error('GitHub draft feedback failed:', error);
      githubImportStatus.textContent = 'Could not reach the server. Please try again.';
    }
  });
}

if (githubBlindFeedbackButton) {
  githubBlindFeedbackButton.addEventListener('click', async () => {
    const sessionId = githubDraftPanel.dataset.sessionId;
    githubImportStatus.textContent = '';

    try {
      const response = await postJson('/api/projects/git-refine-blind', {
        session_id: sessionId,
        feedback: githubFeedback.value,
      });
      if (!response.ok) {
        const result = await response.json();
        githubImportStatus.textContent = result.error || 'Could not create a blind preview.';
        return;
      }

      const result = await response.json();
      showGitHubBlindPreview(result);
    } catch (error) {
      console.error('Blind GitHub draft refinement failed:', error);
      githubImportStatus.textContent = 'Could not reach the server. Please try again.';
    }
  });
}

if (githubApproveButton) {
  githubApproveButton.addEventListener('click', async () => {
    const sessionId = githubDraftPanel.dataset.sessionId;
    githubImportStatus.textContent = '';

    try {
      const response = await postJson('/api/projects/git-commit', {
        session_id: sessionId,
      });
      if (!response.ok) {
        const result = await response.json();
        githubImportStatus.textContent = result.error || 'Could not save the project.';
        return;
      }

      const result = await response.json();
      appendProjectCard(result);
      githubDraftPanel.classList.add('hidden');
      delete githubDraftPanel.dataset.sessionId;
      handleFilter();
      githubImportStatus.textContent = 'Project saved.';
    } catch (error) {
      console.error('GitHub project approval failed:', error);
      githubImportStatus.textContent = 'Could not reach the server. Please try again.';
    }
  });
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('.upvote-btn');

  if (!button) {
    return;
  }

  const card = button.closest('.card');

  if (!card) {
    return;
  }

  const projectId = card.dataset.projectId;
  const likeCount = card.querySelector('.like-count');

  if (!likeCount || !projectId) {
    return;
  }

  const response = await fetch(`/api/projects/${projectId}/upvote`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
  });

  if (!response.ok) {
    return;
  }

  const data = await response.json();
  likeCount.textContent = data.likes;
  updateTrendingBadge(card, Number(data.likes));
});
