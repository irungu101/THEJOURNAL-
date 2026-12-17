import { useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/useAuth'
import { articleApi } from './articleApi'
import { articleQueryKeys } from './articleQueryKeys'
import type {
  ArticleComment,
  ArticleCommentPayload,
  ArticleCreatePayload,
  ArticleDetailEntry,
  ArticleListEntry,
  ArticleListResponse,
  ArticlePurchasePaymentVerification,
  ArticleSearchFilters,
  ArticleUpdatePayload,
  CategoryListEntry,
  CommunityDiscussionListResponse,
  CreatorArticleFilters,
  CreatorArticleListEntry,
  CreatorArticleListResponse,
} from './articleTypes'

export function useArticles(
  filters: ArticleSearchFilters = {},
  enabled = true,
) {
  return useQuery({
    queryKey: articleQueryKeys.list(filters),
    queryFn: () => articleApi.getArticles(filters),
    enabled,
  })
}

export function useArticleBySlug(
  slug: string | undefined,
  sessionScope: string = 'anonymous',
  enabled = true,
) {
  return useQuery({
    queryKey: slug
      ? articleQueryKeys.detail(slug, sessionScope)
      : ['articles', 'detail', sessionScope, undefined],
    queryFn: ({ signal }) =>
      articleApi.getArticleBySlug(slug as string, signal),
    enabled: Boolean(slug) && enabled,
  })
}

export function usePrefetchArticle() {
  const queryClient = useQueryClient()
  const { isLoading, user } = useAuth()
  const sessionScope = isLoading
    ? 'resolving'
    : user
      ? `user:${user.id}`
      : 'anonymous'

  return useCallback(
    (slug: string | undefined) => {
      if (!slug || isLoading) return
      void queryClient.prefetchQuery({
        queryKey: articleQueryKeys.detail(slug, sessionScope),
        queryFn: () => articleApi.getArticleBySlug(slug),
      })
    },
    [isLoading, queryClient, sessionScope],
  )
}

export function useArticleComments(slug: string, enabled = true) {
  return useQuery({
    queryKey: articleQueryKeys.comments(slug),
    queryFn: () => articleApi.getArticleComments(slug),
    enabled,
  })
}

export function useCommunityDiscussions(page = 1, pageSize = 12) {
  return useQuery({
    queryKey: articleQueryKeys.communityDiscussions(page, pageSize),
    queryFn: () => articleApi.getCommunityDiscussions({ page, pageSize }),
  })
}

export function useCreateArticleComment(slug: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: ArticleCommentPayload) =>
      articleApi.createArticleComment(slug, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: articleQueryKeys.comments(slug),
      })
    },
  })
}

export function useInitializeArticlePurchase() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (articleId: number) =>
      articleApi.initializeArticlePurchase(articleId),
    onError: async () => {
      await queryClient.invalidateQueries({
        queryKey: articleQueryKeys.all,
      })
    },
  })
}

export function useVerifyArticlePurchase(userId: number | undefined) {
  const queryClient = useQueryClient()

  return useMutation<ArticlePurchasePaymentVerification, Error, string>({
    mutationFn: (reference) =>
      articleApi.verifyArticlePurchasePayment(reference),
    onSettled: async () => {
      const invalidations = [
        queryClient.invalidateQueries({
          queryKey: articleQueryKeys.all,
        }),
      ]
      if (userId !== undefined) {
        invalidations.push(
          queryClient.invalidateQueries({
            queryKey: ['reader', userId],
          }),
        )
      }
      await Promise.all(invalidations)
    },
  })
}

export function useCategories() {
  return useQuery({
    queryKey: articleQueryKeys.categories.list(),
    queryFn: articleApi.getCategories,
  })
}

export function useCategoryBySlug(slug: string | undefined) {
  return useQuery({
    queryKey: slug ? articleQueryKeys.categories.detail(slug) : ['categories', 'detail', undefined],
    queryFn: () => articleApi.getCategoryBySlug(slug as string),
    enabled: Boolean(slug),
  })
}

export function useTags() {
  return useQuery({
    queryKey: articleQueryKeys.tags.list(),
    queryFn: articleApi.getTags,
  })
}

export function useCreatorArticles(filters: CreatorArticleFilters = {}) {
  return useQuery({
    queryKey: articleQueryKeys.creator.list(filters),
    queryFn: () => articleApi.getCreatorArticles(filters),
  })
}

export function useCreatorArticle(id: number | undefined) {
  return useQuery({
    queryKey: id ? articleQueryKeys.creator.detail(id) : ['creator', 'articles', 'detail', undefined],
    queryFn: () => articleApi.getCreatorArticle(id as number),
    enabled: Boolean(id),
  })
}

export function useCreateArticle() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: ArticleCreatePayload) =>
      articleApi.createArticle(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: articleQueryKeys.creator.all,
      })
      queryClient.invalidateQueries({
        queryKey: articleQueryKeys.all,
      })
    },
  })
}

export function useUpdateArticle() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number
      payload: ArticleUpdatePayload
    }) => articleApi.updateArticle(id, payload),
    onSuccess: (_data, { id }) => {
      queryClient.invalidateQueries({
        queryKey: articleQueryKeys.creator.all,
      })
      queryClient.invalidateQueries({
        queryKey: articleQueryKeys.all,
      })
      queryClient.setQueryData(
        articleQueryKeys.creator.detail(id),
        _data,
      )
    },
  })
}

export function useDeleteArticle() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: number) => articleApi.deleteArticle(id),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: articleQueryKeys.creator.all,
      })
      queryClient.invalidateQueries({
        queryKey: articleQueryKeys.all,
      })
    },
  })
}

export type {
  ArticleComment,
  ArticleCommentPayload,
  ArticleCreatePayload,
  ArticleDetailEntry,
  ArticleListEntry,
  ArticleListResponse,
  ArticlePurchasePaymentVerification,
  ArticleSearchFilters,
  ArticleUpdatePayload,
  CategoryListEntry,
  CommunityDiscussionListResponse,
  CreatorArticleFilters,
  CreatorArticleListEntry,
  CreatorArticleListResponse,
}