"use client";

import type { CollectionInfo } from "@silvana-one/api";
import { Layers, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { TableRowsSkeleton } from "@/components/ui/skeleton";
import { useTokenDetails } from "@/context/details";
import {
  algoliaGetCollectionLeaderBoard,
  algoliaGetCollectionList,
  algoliaGetUsersLeaderBoard,
} from "@/lib/search";
import { shortenString } from "@/lib/short";

export interface LeaderboardItem {
  name?: string;
  address: string;
  count: number;
}

export function Leaderboard() {
  const [filterAction, setFilterAction] = useState<"collections" | "users">(
    "collections"
  );
  const [isLoading, setIsLoading] = useState(true);
  const [collectionsError, setCollectionsError] = useState<string | undefined>(
    undefined
  );
  const [usersError, setUsersError] = useState<string | undefined>(undefined);
  const [collections, setCollections] = useState<LeaderboardItem[]>([]);
  const [users, setUsers] = useState<LeaderboardItem[]>([]);
  const { state, dispatch } = useTokenDetails();
  const collectionsCacheRef = useRef(state.collections);
  collectionsCacheRef.current = state.collections;
  const requestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  const setCollection = useCallback(
    (info: CollectionInfo) =>
      dispatch({
        type: "SET_COLLECTION_INFO",
        payload: { collectionAddress: info.collectionAddress, info },
      }),
    [dispatch]
  );

  const loadLeaderboard = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    const isStale = () => !isMountedRef.current || requestIdRef.current !== reqId;

    setIsLoading(true);
    setCollectionsError(undefined);
    setUsersError(undefined);

    try {
      const [collectionsRes, usersRes, collectionListRes] = await Promise.all([
        algoliaGetCollectionLeaderBoard(),
        algoliaGetUsersLeaderBoard(),
        algoliaGetCollectionList(),
      ]);

      if (isStale()) return;

      const cached = collectionsCacheRef.current;
      const nameMap = new Map<string, string>();
      if (collectionListRes.ok) {
        for (const info of collectionListRes.collections) {
          setCollection(info);
          if (info.collectionName) {
            nameMap.set(info.collectionAddress, info.collectionName);
          }
        }
      }

      if (collectionsRes.ok) {
        const initialCollections: LeaderboardItem[] = collectionsRes.items
          .map((col) => ({
            address: col.collectionAddress,
            count: col.minted,
            name:
              cached?.[col.collectionAddress]?.info?.collectionName ??
              nameMap.get(col.collectionAddress),
          }))
          .sort((a, b) => b.count - a.count);
        setCollections(initialCollections);
      } else {
        setCollections([]);
        setCollectionsError(
          collectionsRes.error || "Could not load collection leaderboard."
        );
      }

      if (usersRes.ok) {
        const initialUsers: LeaderboardItem[] = usersRes.items.map((user) => ({
          address: user.userAddress,
          count: user.owned,
        }));
        setUsers(initialUsers);
      } else {
        setUsers([]);
        setUsersError(usersRes.error || "Could not load user leaderboard.");
      }

      setIsLoading(false);
    } catch {
      if (!isStale()) {
        setCollectionsError("Could not load leaderboard data.");
        setUsersError("Could not load leaderboard data.");
        setIsLoading(false);
      }
    }
  }, [setCollection]);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard]);

  const activeRows = filterAction === "collections" ? collections : users;
  const activeError =
    filterAction === "collections" ? collectionsError : usersError;

  return (
    <section className="py-12 sm:py-16">
      <div className="container max-w-5xl">
        <h1 className="mb-8 text-center font-display text-4xl text-jacarta-700 dark:text-white sm:text-5xl">
          Leaderboard
        </h1>

        <fieldset className="flex flex-wrap gap-2 rounded-t-xl border border-jacarta-100 bg-light-base p-4 dark:border-jacarta-600 dark:bg-jacarta-800">
          <legend className="sr-only">Leaderboard view</legend>
          <button
            type="button"
            aria-pressed={filterAction === "collections"}
            onClick={() => setFilterAction("collections")}
            className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              filterAction === "collections"
                ? "border-accent bg-accent text-white"
                : "border-jacarta-100 bg-white text-jacarta-700 hover:border-accent hover:text-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:hover:border-accent-light"
            }`}
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
            <span>Collections</span>
          </button>

          <button
            type="button"
            aria-pressed={filterAction === "users"}
            onClick={() => setFilterAction("users")}
            className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              filterAction === "users"
                ? "border-accent bg-accent text-white"
                : "border-jacarta-100 bg-white text-jacarta-700 hover:border-accent hover:text-accent dark:border-jacarta-600 dark:bg-jacarta-700 dark:text-white dark:hover:border-accent-light"
            }`}
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>Users</span>
          </button>
        </fieldset>

        <div aria-live="polite">
          {activeError && (
            <div
              role="alert"
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red/30 bg-red/10 p-4 text-sm text-jacarta-700 dark:text-white"
            >
              <span>{activeError}</span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void loadLeaderboard()}
              >
                Retry
              </Button>
            </div>
          )}

          {isLoading ? (
            <div className="mt-4">
              <TableRowsSkeleton rows={6} />
            </div>
          ) : activeError ? null : activeRows.length === 0 ? (
            <div className="rounded-b-xl border border-t-0 border-jacarta-100 bg-white p-10 text-center text-sm text-jacarta-500 dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-jacarta-300">
              No leaderboard entries available yet.
            </div>
          ) : (
            <div className="scrollbar-custom max-h-[32rem] w-full overflow-x-auto overflow-y-auto rounded-b-xl border border-t-0 border-jacarta-100 bg-white text-sm dark:border-jacarta-600 dark:bg-jacarta-800 dark:text-white">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 bg-light-base dark:bg-jacarta-700">
                  <tr>
                    <th
                      scope="col"
                      className="w-16 px-4 py-3 font-display font-semibold text-jacarta-700 dark:text-jacarta-100"
                    >
                      #
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 font-display font-semibold text-jacarta-700 dark:text-jacarta-100"
                    >
                      {filterAction === "collections" ? "Collection" : "User"}
                    </th>
                    <th
                      scope="col"
                      className="w-28 px-4 py-3 text-right font-display font-semibold text-jacarta-700 dark:text-jacarta-100"
                    >
                      NFTs
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-jacarta-100 dark:divide-jacarta-600">
                  {activeRows.map((elm, index) => (
                    <tr key={elm.address}>
                      <td className="whitespace-nowrap px-4 py-3.5 font-semibold tabular-nums text-green-700 dark:text-green-400">
                        {index + 1}
                      </td>
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/${
                            filterAction === "collections"
                              ? "collection"
                              : "user"
                          }/${elm.address}`}
                          className={`text-accent hover:underline dark:text-accent-light ${
                            elm.name ? "font-medium" : "font-mono text-xs sm:text-sm"
                          }`}
                          title={elm.address}
                        >
                          {elm.name ? (
                            elm.name
                          ) : (
                            <>
                              <span className="sm:hidden">
                                {shortenString(elm.address, 18)}
                              </span>
                              <span className="hidden break-all sm:inline">
                                {elm.address}
                              </span>
                            </>
                          )}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right font-medium tabular-nums text-jacarta-700 dark:text-white">
                        {elm.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
