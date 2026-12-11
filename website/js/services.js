document.addEventListener("DOMContentLoaded", async () => {
  const { getSupabaseClient, fetchCurrentMemberProfile, escapeHtml, formatDate } = window.LibraryApp;

  const pageLoading = document.getElementById("page-loading");
  const pageContent = document.getElementById("page-content");
  const userBar = document.getElementById("user-bar");
  const userNameEl = document.getElementById("user-name");
  const userEmailEl = document.getElementById("user-email");
  const userRoleBadge = document.getElementById("user-role-badge");
  const signOutBtn = document.getElementById("signout-btn");
  const feedbackEl = document.getElementById("action-feedback");
  const accessSummaryEl = document.getElementById("access-summary");
  const servicesGrid = document.getElementById("services-grid");
  const loansContainer = document.getElementById("loans-container");
  const catalogContainer = document.getElementById("catalog-container");
  const catalogSearchInput = document.getElementById("catalog-search");
  const categoryFilterSelect = document.getElementById("category-filter");
  const availableOnlyCheckbox = document.getElementById("available-only");

  let client;
  let currentProfile = null;
  let allBooks = [];
  let allCategories = [];
  let allLoans = [];

  function showFeedback(message, type) {
    feedbackEl.textContent = message;
    feedbackEl.className = `alert ${type === "error" ? "alert-error" : "alert-success"}`;
    feedbackEl.classList.remove("hidden");
  }

  function clearFeedback() {
    feedbackEl.textContent = "";
    feedbackEl.classList.add("hidden");
  }

  function buildServiceDefinitions(profile) {
    const isActiveMember = profile.is_active && (profile.role === "MEMBER" || profile.role === "ADMIN");
    const isAdmin = profile.is_active && profile.role === "ADMIN";

    return [
      {
        title: "Catalog Search & Availability",
        description: "Browse books, authors, categories, and live physical copy availability.",
        scope: "Tables: books, categories, authors, book_copies, copy_availability",
        authorized: isActiveMember,
        reason: isActiveMember ? "Authorized" : "Inactive Account",
      },
      {
        title: "Borrow Available Copies",
        description: "Check out available active library copies for a 14-day loan period.",
        scope: "Policy: members_borrow_available_copy (INSERT on loans)",
        authorized: isActiveMember,
        reason: isActiveMember ? "Authorized" : "Inactive Account",
      },
      {
        title: "My Loans & Self-Return",
        description: "View your active and past loans and return borrowed copies.",
        scope: "Policies: loans_read_own & members_return_own_loan",
        authorized: isActiveMember,
        reason: isActiveMember ? "Authorized" : "Inactive Account",
      },
      {
        title: "Member Profile Access",
        description: `Signed in as Member #${profile.user_id} (${profile.role}).`,
        scope: "Policy: users_read_own (SELECT own profile)",
        authorized: isActiveMember,
        reason: isActiveMember ? "Authorized" : "Inactive Account",
      },
      {
        title: "Catalog Administration",
        description: "Create, update, or delete books, authors, categories, and book copies.",
        scope: "Policies: *_admin_insert / update / delete",
        authorized: isAdmin,
        reason: isAdmin ? "Authorized" : "Admin Only",
      },
      {
        title: "All-Member Loan Administration",
        description: "Manage or delete loan records across all library members.",
        scope: "Policy: loans_delete_admin",
        authorized: isAdmin,
        reason: isAdmin ? "Authorized" : "Admin Only",
      },
    ];
  }

  function renderAuthorizedServices(profile) {
    const services = buildServiceDefinitions(profile);
    const authorizedCount = services.filter((s) => s.authorized).length;
    accessSummaryEl.textContent = `Role: ${profile.role} · Status: ${
      profile.is_active ? "Active" : "Inactive"
    } · ${authorizedCount} of ${services.length} portal services authorized`;

    servicesGrid.innerHTML = services
      .map(
        (service) => `
        <article class="service-card ${service.authorized ? "" : "is-restricted"}">
          <div>
            <div class="service-card-top">
              <h3>${escapeHtml(service.title)}</h3>
              <span class="badge ${service.authorized ? "badge-success" : "badge-neutral"}">
                ${escapeHtml(service.reason)}
              </span>
            </div>
            <p>${escapeHtml(service.description)}</p>
          </div>
          <div class="service-scope">${escapeHtml(service.scope)}</div>
        </article>
      `
      )
      .join("");
  }

  function renderLoans() {
    if (!allLoans.length) {
      loansContainer.innerHTML = `<div class="empty-state">You have no loans on record yet. Borrow an available copy below to get started.</div>`;
      return;
    }

    const now = Date.now();
    const rows = allLoans
      .map((loan) => {
        const copy = loan.book_copies || {};
        const book = copy.books || {};
        const category = book.categories?.name || "—";
        const isReturned = Boolean(loan.returned_at);
        const isOverdue = !isReturned && new Date(loan.due_at).getTime() < now;

        let statusBadge = `<span class="badge badge-warn">Active</span>`;
        if (isReturned) {
          statusBadge = `<span class="badge badge-neutral">Returned (${escapeHtml(formatDate(loan.returned_at))})</span>`;
        } else if (isOverdue) {
          statusBadge = `<span class="badge badge-danger">Overdue</span>`;
        }

        const actionCell = isReturned
          ? `<span class="section-subtitle">Completed</span>`
          : `<button type="button" class="btn btn-secondary btn-sm return-loan-btn" data-loan-id="${escapeHtml(loan.loan_id)}">Return Book</button>`;

        return `
          <tr>
            <td>
              <strong>${escapeHtml(book.title || "Untitled Book")}</strong><br />
              <span class="section-subtitle">${escapeHtml(category)}</span>
            </td>
            <td><span class="copy-barcode">${escapeHtml(copy.barcode || `#${loan.copy_id}`)}</span></td>
            <td>${escapeHtml(formatDate(loan.borrowed_at))}</td>
            <td>${escapeHtml(formatDate(loan.due_at))}</td>
            <td>${statusBadge}</td>
            <td>${actionCell}</td>
          </tr>
        `;
      })
      .join("");

    loansContainer.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Book</th>
            <th>Copy Barcode</th>
            <th>Borrowed</th>
            <th>Due Date</th>
            <th>Status</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  function normalizeAvailability(copy) {
    const raw = copy.copy_availability;
    if (Array.isArray(raw)) return raw[0] || null;
    return raw || null;
  }

  function renderCatalog() {
    const query = catalogSearchInput.value.trim().toLowerCase();
    const selectedCategory = categoryFilterSelect.value;
    const availableOnly = availableOnlyCheckbox.checked;

    const filtered = allBooks.filter((book) => {
      if (selectedCategory && String(book.categories?.category_id) !== selectedCategory) {
        return false;
      }

      const authorsText = (book.book_authors || [])
        .map((ba) => ba.authors?.full_name || "")
        .join(" ")
        .toLowerCase();

      if (query) {
        const matchesTitle = (book.title || "").toLowerCase().includes(query);
        const matchesIsbn = (book.isbn || "").toLowerCase().includes(query);
        const matchesAuthor = authorsText.includes(query);
        if (!matchesTitle && !matchesIsbn && !matchesAuthor) {
          return false;
        }
      }

      if (availableOnly) {
        const hasAvailable = (book.book_copies || []).some((copy) => {
          const avail = normalizeAvailability(copy);
          return copy.is_active && (!avail || !avail.is_borrowed);
        });
        if (!hasAvailable) return false;
      }

      return true;
    });

    if (!filtered.length) {
      catalogContainer.innerHTML = `<div class="empty-state">No books match your current filter criteria.</div>`;
      return;
    }

    catalogContainer.innerHTML = filtered
      .map((book) => {
        const authors = (book.book_authors || [])
          .map((ba) => ba.authors?.full_name)
          .filter(Boolean)
          .join(", ");
        const copies = (book.book_copies || []).slice().sort((a, b) => a.copy_id - b.copy_id);
        const availableCount = copies.filter((copy) => {
          const avail = normalizeAvailability(copy);
          return copy.is_active && (!avail || !avail.is_borrowed);
        }).length;

        const copyPills = copies
          .map((copy) => {
            const avail = normalizeAvailability(copy);
            const isBorrowed = Boolean(avail && avail.is_borrowed);

            if (!copy.is_active) {
              return `
                <div class="copy-pill">
                  <span class="copy-barcode">${escapeHtml(copy.barcode)}</span>
                  <span class="badge badge-neutral">Inactive</span>
                </div>
              `;
            }

            if (isBorrowed) {
              return `
                <div class="copy-pill">
                  <span class="copy-barcode">${escapeHtml(copy.barcode)}</span>
                  <span class="badge badge-warn">Borrowed</span>
                </div>
              `;
            }

            return `
              <div class="copy-pill">
                <span class="copy-barcode">${escapeHtml(copy.barcode)}</span>
                <span class="badge badge-success">Available</span>
                <button
                  type="button"
                  class="btn btn-primary btn-sm borrow-copy-btn"
                  data-copy-id="${escapeHtml(copy.copy_id)}"
                  data-book-title="${escapeHtml(book.title)}"
                >
                  Borrow
                </button>
              </div>
            `;
          })
          .join("");

        return `
          <article class="book-item">
            <div class="book-header">
              <div>
                <h3 class="book-title">${escapeHtml(book.title)}</h3>
                <p class="book-meta">
                  ${escapeHtml(authors || "Unknown Author")}
                  ${book.publication_year ? ` · ${escapeHtml(book.publication_year)}` : ""}
                  ${book.isbn ? ` · ISBN ${escapeHtml(book.isbn)}` : ""}
                </p>
              </div>
              <div class="user-bar">
                <span class="badge badge-neutral">${escapeHtml(book.categories?.name || "Uncategorized")}</span>
                <span class="badge ${availableCount > 0 ? "badge-success" : "badge-warn"}">
                  ${availableCount} available
                </span>
              </div>
            </div>
            <div class="copies-row">
              ${copyPills || `<span class="section-subtitle">No physical copies registered.</span>`}
            </div>
          </article>
        `;
      })
      .join("");
  }

  async function loadDatabaseData() {
    const [categoriesRes, booksRes, loansRes] = await Promise.all([
      client.from("categories").select("category_id, name").order("name", { ascending: true }),
      client
        .from("books")
        .select(
          `
          book_id,
          title,
          isbn,
          publication_year,
          categories ( category_id, name ),
          book_authors ( authors ( author_id, full_name ) ),
          book_copies (
            copy_id,
            barcode,
            is_active,
            copy_availability ( is_borrowed, updated_at )
          )
        `
        )
        .order("title", { ascending: true }),
      client
        .from("loans")
        .select(
          `
          loan_id,
          copy_id,
          member_id,
          borrowed_at,
          due_at,
          returned_at,
          book_copies (
            barcode,
            books (
              book_id,
              title,
              categories ( name )
            )
          )
        `
        )
        .order("borrowed_at", { ascending: false }),
    ]);

    if (categoriesRes.error) throw categoriesRes.error;
    if (booksRes.error) throw booksRes.error;
    if (loansRes.error) throw loansRes.error;

    allCategories = categoriesRes.data || [];
    allBooks = booksRes.data || [];
    allLoans = loansRes.data || [];

    const previousCategory = categoryFilterSelect.value;
    categoryFilterSelect.innerHTML =
      `<option value="">All Categories</option>` +
      allCategories
        .map((c) => `<option value="${escapeHtml(c.category_id)}">${escapeHtml(c.name)}</option>`)
        .join("");
    categoryFilterSelect.value = previousCategory;

    renderLoans();
    renderCatalog();
  }

  async function handleBorrowCopy(copyId, bookTitle, button) {
    clearFeedback();
    button.disabled = true;
    button.textContent = "Borrowing...";

    try {
      const dueAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
      const { error } = await client.from("loans").insert({
        copy_id: Number(copyId),
        member_id: currentProfile.user_id,
        due_at: dueAt,
      });

      if (error) {
        showFeedback(error.message || "Could not borrow this copy.", "error");
        return;
      }

      await loadDatabaseData();
      showFeedback(`Borrowed "${bookTitle}". Due back on ${formatDate(dueAt)}.`, "success");
    } catch (err) {
      showFeedback(err?.message || "Failed to borrow copy.", "error");
    } finally {
      button.disabled = false;
    }
  }

  async function handleReturnLoan(loanId, button) {
    clearFeedback();
    button.disabled = true;
    button.textContent = "Returning...";

    try {
      const { error } = await client
        .from("loans")
        .update({ returned_at: new Date().toISOString() })
        .eq("loan_id", Number(loanId));

      if (error) {
        showFeedback(error.message || "Could not return this loan.", "error");
        return;
      }

      await loadDatabaseData();
      showFeedback("Book returned successfully.", "success");
    } catch (err) {
      showFeedback(err?.message || "Failed to return book.", "error");
    } finally {
      button.disabled = false;
    }
  }

  try {
    client = getSupabaseClient();
    const { user, profile, error } = await fetchCurrentMemberProfile(client);

    if (error || !user || !profile || !profile.is_active) {
      if (user) {
        await client.auth.signOut();
      }
      window.location.replace("index.html");
      return;
    }

    currentProfile = profile;
    userNameEl.textContent = profile.full_name;
    userEmailEl.textContent = profile.email;
    userRoleBadge.textContent = profile.role;
    userBar.classList.remove("hidden");

    renderAuthorizedServices(profile);
    await loadDatabaseData();

    pageLoading.classList.add("hidden");
    pageContent.classList.remove("hidden");
  } catch (err) {
    pageLoading.textContent = err?.message || "Failed to load authorized services.";
    return;
  }

  signOutBtn.addEventListener("click", async () => {
    signOutBtn.disabled = true;
    await client.auth.signOut();
    window.location.replace("index.html");
  });

  catalogSearchInput.addEventListener("input", renderCatalog);
  categoryFilterSelect.addEventListener("change", renderCatalog);
  availableOnlyCheckbox.addEventListener("change", renderCatalog);

  catalogContainer.addEventListener("click", (event) => {
    const btn = event.target.closest(".borrow-copy-btn");
    if (!btn) return;
    handleBorrowCopy(btn.dataset.copyId, btn.dataset.bookTitle, btn);
  });

  loansContainer.addEventListener("click", (event) => {
    const btn = event.target.closest(".return-loan-btn");
    if (!btn) return;
    handleReturnLoan(btn.dataset.loanId, btn);
  });
});
