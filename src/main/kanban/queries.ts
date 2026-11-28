/** The only GraphQL text the app ever sends to GitLab; every value goes in as a variable. */

const CARD_FIELDS = `nodes {
        title
        reference
        webUrl
        state
        updatedAt
        closedAt
        widgets {
          ... on WorkItemWidgetLabels { labels { nodes { title } } }
          ... on WorkItemWidgetAssignees { assignees { nodes { username } } }
          ... on WorkItemWidgetMilestone { milestone { title } }
          ... on WorkItemWidgetHierarchy { parent { iid title reference } }
          ... on WorkItemWidgetDevelopment { relatedMergeRequests { nodes { reference title state } } }
          ... on WorkItemWidgetDescription { description }
        }
      }
      pageInfo { hasNextPage endCursor }`

/** Open cards of every work item type, a page of 100 at a time. */
export const OPEN_CARDS_QUERY = `query KanbanOpenCards($fullPath: ID!, $after: String) {
  project(fullPath: $fullPath) {
    workItems(state: opened, first: 100, after: $after) {
      ${CARD_FIELDS}
    }
  }
}`

/** Cards closed since `closedAfter`, a page of 100 at a time. */
export const CLOSED_CARDS_QUERY = `query KanbanClosedCards($fullPath: ID!, $after: String, $closedAfter: Time) {
  project(fullPath: $fullPath) {
    workItems(state: closed, closedAfter: $closedAfter, first: 100, after: $after) {
      ${CARD_FIELDS}
    }
  }
}`

/** The project's first board, with its lists in board order. */
export const BOARD_QUERY = `query KanbanBoard($fullPath: ID!) {
  project(fullPath: $fullPath) {
    boards(first: 1) {
      nodes {
        lists {
          nodes { title position listType label { title } }
        }
      }
    }
  }
}`
