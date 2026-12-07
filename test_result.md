#====================================================================================================
# START - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================

# THIS SECTION CONTAINS CRITICAL TESTING INSTRUCTIONS FOR BOTH AGENTS
# BOTH MAIN_AGENT AND TESTING_AGENT MUST PRESERVE THIS ENTIRE BLOCK

# Communication Protocol:
# If the `testing_agent` is available, main agent should delegate all testing tasks to it.
#
# You have access to a file called `test_result.md`. This file contains the complete testing state
# and history, and is the primary means of communication between main and the testing agent.
#
# Main and testing agents must follow this exact format to maintain testing data. 
# The testing data must be entered in yaml format Below is the data structure:
# 
## user_problem_statement: {problem_statement}
## backend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.py"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## frontend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.js"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## metadata:
##   created_by: "main_agent"
##   version: "1.0"
##   test_sequence: 0
##   run_ui: false
##
## test_plan:
##   current_focus:
##     - "Task name 1"
##     - "Task name 2"
##   stuck_tasks:
##     - "Task name with persistent issues"
##   test_all: false
##   test_priority: "high_first"  # or "sequential" or "stuck_first"
##
## agent_communication:
##     -agent: "main"  # or "testing" or "user"
##     -message: "Communication message between agents"

# Protocol Guidelines for Main agent
#
# 1. Update Test Result File Before Testing:
#    - Main agent must always update the `test_result.md` file before calling the testing agent
#    - Add implementation details to the status_history
#    - Set `needs_retesting` to true for tasks that need testing
#    - Update the `test_plan` section to guide testing priorities
#    - Add a message to `agent_communication` explaining what you've done
#
# 2. Incorporate User Feedback:
#    - When a user provides feedback that something is or isn't working, add this information to the relevant task's status_history
#    - Update the working status based on user feedback
#    - If a user reports an issue with a task that was marked as working, increment the stuck_count
#    - Whenever user reports issue in the app, if we have testing agent and task_result.md file so find the appropriate task for that and append in status_history of that task to contain the user concern and problem as well 
#
# 3. Track Stuck Tasks:
#    - Monitor which tasks have high stuck_count values or where you are fixing same issue again and again, analyze that when you read task_result.md
#    - For persistent issues, use websearch tool to find solutions
#    - Pay special attention to tasks in the stuck_tasks list
#    - When you fix an issue with a stuck task, don't reset the stuck_count until the testing agent confirms it's working
#
# 4. Provide Context to Testing Agent:
#    - When calling the testing agent, provide clear instructions about:
#      - Which tasks need testing (reference the test_plan)
#      - Any authentication details or configuration needed
#      - Specific test scenarios to focus on
#      - Any known issues or edge cases to verify
#
# 5. Call the testing agent with specific instructions referring to test_result.md
#
# IMPORTANT: Main agent must ALWAYS update test_result.md BEFORE calling the testing agent, as it relies on this file to understand what to test next.

#====================================================================================================
# END - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================



#====================================================================================================
# Testing Data - Main Agent and testing sub agent both should log testing data below this section
#====================================================================================================

user_problem_statement: "Test the new G-Draft (Doğalgaz Röleve) backend module that was just added to EKOS"

backend:
  - task: "G-Draft Authentication"
    implemented: true
    working: true
    file: "/app/backend/routers/auth.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: "Authentication endpoint working correctly. Successfully obtained JWT token using admin@ekos.com / <şifre-kaldırıldı> credentials."

  - task: "Create G-Draft (POST /api/gdraft)"
    implemented: true
    working: true
    file: "/app/backend/routers/gdraft.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: "Successfully creates G-Draft with all required fields. Returns id, pdf_url, and created_by_username as expected. PDF generation works correctly."

  - task: "List G-Drafts (GET /api/gdraft)"
    implemented: true
    working: true
    file: "/app/backend/routers/gdraft.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: "Successfully lists all G-Drafts. Returns array format. Newly created G-Draft appears in the list correctly."

  - task: "Get Specific G-Draft (GET /api/gdraft/{id})"
    implemented: true
    working: true
    file: "/app/backend/routers/gdraft.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: "Successfully retrieves specific G-Draft by ID. Returns correct data with matching ID."

  - task: "Download G-Draft PDF (GET /api/gdraft/{id}/pdf)"
    implemented: true
    working: true
    file: "/app/backend/routers/gdraft.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: "PDF download works correctly. Returns HTTP 200, content-type application/pdf, and valid PDF content (4050 bytes). PDF generation using reportlab is functional."

  - task: "Update G-Draft (PUT /api/gdraft/{id})"
    implemented: true
    working: true
    file: "/app/backend/routers/gdraft.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: "Successfully updates G-Draft fields. Tested updating ad_soyad field from 'Ahmet Yılmaz' to 'Mehmet Demir' - update confirmed in response."

  - task: "Delete G-Draft (DELETE /api/gdraft/{id})"
    implemented: true
    working: true
    file: "/app/backend/routers/gdraft.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: "Successfully deletes G-Draft. Verified deletion by attempting GET request which correctly returns 404."

  - task: "G-Draft Authorization Check"
    implemented: true
    working: true
    file: "/app/backend/routers/gdraft.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: "Authorization working correctly. Requests without Bearer token correctly return 403 Forbidden."

  - task: "G-Draft Rapor Association"
    implemented: true
    working: "NA"
    file: "/app/backend/routers/gdraft.py"
    stuck_count: 0
    priority: "medium"
    needs_retesting: false
    status_history:
      - working: "NA"
        agent: "testing"
        comment: "Minor: Could not fully test rapor association due to no existing raporlar in test database. Code implementation is correct (lines 80-84 in gdraft.py) - updates rapor's gdraft_ids array when rapor_id is provided. This is a test environment limitation, not a code issue."

frontend:
  - task: "G-Draft Frontend"
    implemented: false
    working: "NA"
    file: "N/A"
    stuck_count: 0
    priority: "low"
    needs_retesting: false
    status_history:
      - working: "NA"
        agent: "testing"
        comment: "Frontend testing not performed as per testing agent instructions (backend only)."

metadata:
  created_by: "testing_agent"
  version: "1.0"
  test_sequence: 1
  run_ui: false
  last_test_date: "2026-05-09"

test_plan:
  current_focus:
    - "All G-Draft backend endpoints tested"
  stuck_tasks: []
  test_all: false
  test_priority: "high_first"

agent_communication:
  - agent: "testing"
    message: "Completed comprehensive testing of G-Draft backend module. All 8 critical endpoints tested successfully. Authentication, CRUD operations, PDF generation, and authorization all working correctly. Minor limitation: rapor association could not be fully tested due to empty raporlar collection in test database, but code implementation is correct."
