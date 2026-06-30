document.addEventListener('DOMContentLoaded', () => {
    // UI Elements
    const btnRefresh = document.getElementById('btn-refresh');
    const spinnerIcon = btnRefresh.querySelector('.spinner-icon');
    const searchInput = document.getElementById('search-input');
    const filterChips = document.querySelectorAll('.filter-chip');
    const loadingState = document.getElementById('loading-state');
    const errorState = document.getElementById('error-state');
    const errorMsg = document.getElementById('error-msg');
    const btnRetry = document.getElementById('btn-retry');
    const feedTimeline = document.getElementById('feed-timeline');
    const noResultsState = document.getElementById('no-results-state');
    const btnClearSearch = document.getElementById('btn-clear-search');
    
    // Stats Elements
    const statTotal = document.getElementById('stat-total');
    const statFeatures = document.getElementById('stat-features');
    const statChanges = document.getElementById('stat-changes');
    const statDeprecations = document.getElementById('stat-deprecations');
    
    // Modal Elements
    const tweetModal = document.getElementById('tweet-modal');
    const btnModalClose = document.getElementById('btn-modal-close');
    const tweetTextarea = document.getElementById('tweet-textarea');
    const charCount = document.getElementById('char-count');
    const charWarning = document.getElementById('char-warning');
    const btnTweetCopy = document.getElementById('btn-tweet-copy');
    const btnTweetSend = document.getElementById('btn-tweet-send');
    const toast = document.getElementById('toast');

    // App State
    let rawFeedEntries = [];
    let parsedUpdates = []; // Flattened list of individual updates
    let currentFilters = {
        type: 'all',
        query: ''
    };

    // Initialize application
    init();

    function init() {
        fetchFeed();

        // Event Listeners
        btnRefresh.addEventListener('click', () => fetchFeed(true));
        btnRetry.addEventListener('click', () => fetchFeed(true));
        btnClearSearch.addEventListener('click', clearFilters);
        
        // Search & Filter
        searchInput.addEventListener('input', debounce((e) => {
            currentFilters.query = e.target.value.trim().toLowerCase();
            applyFiltersAndRender();
        }, 300));

        filterChips.forEach(chip => {
            chip.addEventListener('click', () => {
                filterChips.forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                currentFilters.type = chip.dataset.type;
                
                // Synchronize stats card active state if they share the same filter
                updateStatsCardsActiveState(chip.dataset.type);
                
                applyFiltersAndRender();
            });
        });

        // Stats cards click triggers filters
        document.querySelectorAll('.stat-card').forEach(card => {
            card.addEventListener('click', () => {
                const filterType = card.dataset.filter;
                
                // Synchronize filter chips
                filterChips.forEach(c => {
                    if (c.dataset.type === filterType) {
                        c.classList.add('active');
                    } else {
                        c.classList.remove('active');
                    }
                });
                
                // Set filter type and render
                currentFilters.type = filterType;
                updateStatsCardsActiveState(filterType);
                applyFiltersAndRender();
            });
        });

        // Modal Close
        btnModalClose.addEventListener('click', closeTweetModal);
        tweetModal.querySelector('.modal-backdrop').addEventListener('click', closeTweetModal);

        // Tweet compose character tracking
        tweetTextarea.addEventListener('input', (e) => {
            const count = e.target.value.length;
            charCount.textContent = count;
            if (count > 280) {
                charCount.style.color = '#ff1744';
                charWarning.classList.remove('hidden');
                btnTweetSend.disabled = true;
                btnTweetSend.style.opacity = '0.5';
            } else {
                charCount.style.color = 'var(--text-secondary)';
                charWarning.classList.add('hidden');
                btnTweetSend.disabled = false;
                btnTweetSend.style.opacity = '1';
            }
        });
    }

    // API Call
    async function fetchFeed(isRefresh = false) {
        if (isRefresh) {
            spinnerIcon.classList.add('spinning');
            btnRefresh.disabled = true;
        }
        
        showState('loading');
        
        try {
            const response = await fetch('/api/release-notes');
            if (!response.ok) {
                const errData = await response.json();
                throw new Error(errData.error || 'Server error occurred');
            }
            
            const data = await response.json();
            rawFeedEntries = data.entries || [];
            processFeedEntries(rawFeedEntries);
            calculateStats();
            applyFiltersAndRender();
            showState('content');
        } catch (error) {
            console.error('Error fetching feed:', error);
            errorMsg.textContent = error.message;
            showState('error');
        } finally {
            if (isRefresh) {
                spinnerIcon.classList.remove('spinning');
                btnRefresh.disabled = false;
            }
        }
    }

    // Process & group Atom html content into structured updates
    function processFeedEntries(entries) {
        parsedUpdates = [];
        const parser = new DOMParser();

        entries.forEach(entry => {
            const doc = parser.parseFromString(entry.content, 'text/html');
            const body = doc.body;
            
            // Temporary holders
            let currentType = 'Other';
            let currentContentNodes = [];
            
            // Loop through child nodes to group by H3 tags
            Array.from(body.childNodes).forEach(node => {
                if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'H3') {
                    // Save previous update if exists
                    if (currentContentNodes.length > 0 || currentType !== 'Other') {
                        saveUpdate(entry, currentType, currentContentNodes);
                    }
                    // Reset for new block
                    currentType = node.textContent.trim();
                    currentContentNodes = [];
                } else {
                    currentContentNodes.push(node);
                }
            });

            // Save the last trailing update
            if (currentContentNodes.length > 0 || currentType !== 'Other') {
                saveUpdate(entry, currentType, currentContentNodes);
            }
        });
    }

    function saveUpdate(entry, type, nodes) {
        // Construct temporary div to get innerHTML of parsed nodes
        const tempDiv = document.createElement('div');
        nodes.forEach(node => tempDiv.appendChild(node.cloneNode(true)));
        const cleanHtml = tempDiv.innerHTML.trim();
        const plainText = tempDiv.textContent.trim();

        // Skip completely empty content
        if (!cleanHtml || cleanHtml === '<br>') return;

        // Normalise type naming
        let normType = type;
        if (/feature/i.test(type)) normType = 'Feature';
        else if (/change/i.test(type)) normType = 'Change';
        else if (/deprecation/i.test(type)) normType = 'Deprecation';
        else if (/fix/i.test(type)) normType = 'Fix';
        else normType = 'Other';

        parsedUpdates.push({
            id: entry.id + '_' + Math.random().toString(36).substr(2, 9), // unique key
            date: entry.title, // entry title is the date in this feed
            rawDate: entry.updated,
            type: normType,
            displayType: type, // Original label (e.g. "New Feature", "Change")
            html: cleanHtml,
            text: plainText,
            link: entry.link
        });
    }

    // Stats Calculation
    function calculateStats() {
        const counts = { total: 0, Feature: 0, Change: 0, Deprecation: 0, Fix: 0, Other: 0 };
        parsedUpdates.forEach(update => {
            counts.total++;
            if (counts[update.type] !== undefined) {
                counts[update.type]++;
            } else {
                counts.Other++;
            }
        });

        statTotal.textContent = counts.total;
        statFeatures.textContent = counts.Feature;
        statChanges.textContent = counts.Change;
        statDeprecations.textContent = counts.Deprecation;
    }

    // Apply filter & search settings
    function applyFiltersAndRender() {
        const filtered = parsedUpdates.filter(update => {
            // Type Filter
            const matchesType = (currentFilters.type === 'all') || (update.type === currentFilters.type);
            
            // Search Query Filter
            const matchesSearch = !currentFilters.query || 
                update.text.toLowerCase().includes(currentFilters.query) ||
                update.date.toLowerCase().includes(currentFilters.query) ||
                update.displayType.toLowerCase().includes(currentFilters.query);

            return matchesType && matchesSearch;
        });

        renderFeed(filtered);
    }

    // Render HTML components to timeline
    function renderFeed(updates) {
        if (updates.length === 0) {
            feedTimeline.classList.add('hidden');
            noResultsState.classList.remove('hidden');
            return;
        }

        noResultsState.classList.add('hidden');
        feedTimeline.classList.remove('hidden');
        feedTimeline.innerHTML = '';

        // Group updates by date for display
        const groupedByDate = {};
        updates.forEach(update => {
            if (!groupedByDate[update.date]) {
                groupedByDate[update.date] = [];
            }
            groupedByDate[update.date].push(update);
        });

        // Render each date group
        Object.keys(groupedByDate).forEach(date => {
            const dateGroupUpdates = groupedByDate[date];
            
            const groupEl = document.createElement('div');
            groupEl.className = 'timeline-group';

            // Header for the date
            groupEl.innerHTML = `
                <div class="timeline-date-header">
                    <div class="timeline-dot"></div>
                    <span class="date-label">${date}</span>
                </div>
                <div class="update-card-list"></div>
            `;

            const cardListEl = groupEl.querySelector('.update-card-list');

            // Render updates within this date
            dateGroupUpdates.forEach(update => {
                const cardEl = document.createElement('article');
                cardEl.className = `update-card type-${update.type.toLowerCase()}`;
                
                cardEl.innerHTML = `
                    <div class="card-header">
                        <span class="type-badge badge-${update.type.toLowerCase()}">${update.displayType}</span>
                        <div class="card-actions">
                            <button class="btn-card-copy" title="Copy to clipboard" aria-label="Copy update details">
                                <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M16 1H4C2.9 1 2 1.9 2 3V17H4V3H16V1ZM19 5H8C6.9 5 6 5.9 6 7V21C6 22.1 6.9 23 8 23H19C20.1 23 21 22.1 21 21V7C21 5.9 20.1 5 19 5ZM19 21H8V7H19V21Z" fill="currentColor"/>
                                </svg>
                            </button>
                            <button class="btn-card-tweet" title="Share on X" aria-label="Compose tweet for this update">
                                <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" fill="currentColor"/>
                                </svg>
                            </button>
                        </div>
                    </div>
                    <div class="card-content">
                        ${update.html}
                    </div>
                `;

                // Add card click copy/tweet action bindings
                cardEl.querySelector('.btn-card-copy').addEventListener('click', () => copyToClipboard(update));
                cardEl.querySelector('.btn-card-tweet').addEventListener('click', () => openTweetModal(update));

                cardListEl.appendChild(cardEl);
            });

            feedTimeline.appendChild(groupEl);
        });
    }

    // Toggle different screens states
    function showState(state) {
        loadingState.classList.add('hidden');
        errorState.classList.add('hidden');
        feedTimeline.classList.add('hidden');
        noResultsState.classList.add('hidden');

        if (state === 'loading') loadingState.classList.remove('hidden');
        else if (state === 'error') errorState.classList.remove('hidden');
        else if (state === 'content') feedTimeline.classList.remove('hidden');
    }

    // Clear filters helper
    function clearFilters() {
        searchInput.value = '';
        currentFilters.query = '';
        currentFilters.type = 'all';
        
        filterChips.forEach(c => {
            if (c.dataset.type === 'all') c.classList.add('active');
            else c.classList.remove('active');
        });
        
        updateStatsCardsActiveState('all');
        applyFiltersAndRender();
    }

    function updateStatsCardsActiveState(type) {
        document.querySelectorAll('.stat-card').forEach(card => {
            if (card.dataset.filter === type) {
                card.classList.add('active');
            } else {
                card.classList.remove('active');
            }
        });
    }

    // Copy action
    function copyToClipboard(update) {
        const textToCopy = `BigQuery ${update.type} [${update.date}]:\n${update.text}\n\nRead more: ${update.link}`;
        navigator.clipboard.writeText(textToCopy).then(() => {
            showToast('Copied update details to clipboard!');
        }).catch(err => {
            console.error('Failed to copy text: ', err);
            showToast('Failed to copy to clipboard', true);
        });
    }

    // Tweet Modal actions
    function openTweetModal(update) {
        // Construct beautiful default Tweet text within limits
        const titleText = `BigQuery ${update.type} (${update.date}): `;
        const linkText = `\n${update.link}`;
        
        // Allowed characters for the body text of update
        const maxBodyLen = 280 - titleText.length - linkText.length - 4; // safety gap
        
        let updateText = update.text;
        if (updateText.length > maxBodyLen) {
            updateText = updateText.substring(0, maxBodyLen - 3) + '...';
        }
        
        const defaultTweet = `${titleText}${updateText}${linkText}`;
        
        tweetTextarea.value = defaultTweet;
        charCount.textContent = defaultTweet.length;
        charCount.style.color = 'var(--text-secondary)';
        charWarning.classList.add('hidden');
        
        btnTweetSend.disabled = false;
        btnTweetSend.style.opacity = '1';

        // Bind click functions
        btnTweetCopy.onclick = () => {
            navigator.clipboard.writeText(tweetTextarea.value).then(() => {
                showToast('Tweet content copied!');
            });
        };

        btnTweetSend.onclick = () => {
            const tweetContent = encodeURIComponent(tweetTextarea.value);
            const twitterUrl = `https://twitter.com/intent/tweet?text=${tweetContent}`;
            window.open(twitterUrl, '_blank', 'width=550,height=420');
            closeTweetModal();
        };

        tweetModal.classList.remove('hidden');
        document.body.style.overflow = 'hidden'; // prevent scrolling
    }

    function closeTweetModal() {
        tweetModal.classList.add('hidden');
        document.body.style.overflow = '';
    }

    // Toast helpers
    function showToast(message, isError = false) {
        toast.textContent = message;
        toast.style.background = isError ? 'var(--color-deprecation)' : '#00e676';
        toast.style.color = isError ? 'white' : '#0b0f19';
        toast.classList.remove('hidden');
        
        // Small layout slide-up delay
        setTimeout(() => {
            toast.style.opacity = '1';
            toast.style.transform = 'translateY(0)';
        }, 10);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(15px)';
            setTimeout(() => toast.classList.add('hidden'), 300);
        }, 3000);
    }

    // Helper functions
    function debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }
});
