import React, { useCallback, useMemo } from 'react';
import type { NavigationProp, ParamListBase } from '@react-navigation/native';
import { View } from 'react-native';
import { Tabs, type TabItem } from '@/components-next/common/tabs';

import { tailwind } from '@/theme';
import { useSafeTopInset } from '@/hooks/useSafeTopInset';
import { useSearchScreen } from './hooks/useSearchScreen';
import { SearchHeader } from './components/header/SearchHeader';
import { SearchContent } from './components/views/SearchContent';
import { FadeInView } from './components/shared/FadeInView';
import type { SearchSectionType } from '@/store/search/searchTypes';
import { SEARCH_SECTIONS } from '@/screens/search/config';
import { createRenderItem } from './utils/renderItem';
import i18n from 'i18n';

const SearchScreen = () => {
  // Clamped top padding instead of SafeAreaView edges=['top']: the native view's
  // padding comes from a draw-gated measure that can cache a transient 0 on
  // Android cold start and never self-corrects while the screen is idle.
  const safeTopInset = useSafeTopInset();
  const {
    searchText,
    recentSearches,
    showRecentSearches,
    activeTab,
    expandedSections,
    sectionData,
    isLoading,
    isSearchCompleted,
    tabData,
    searchQuery,
    allSectionsData,
    listRefs,
    handleSearchChange,
    handleRecentSearchSelect,
    handleClearRecentSearches,
    handleBackPress,
    handleLoadMore,
    handleRetry,
    handleViewMore,
    handleTabChange,
    getItemsToShow,
    createEndReachedHandler,
    navigation,
    dispatch,
  } = useSearchScreen();

  const renderItem = useMemo(
    () =>
      createRenderItem(
        searchQuery,
        allSectionsData,
        navigation as NavigationProp<ParamListBase>,
        dispatch,
      ),
    [searchQuery, allSectionsData, navigation, dispatch],
  );

  const handleSectionTabChange = useCallback(
    (sectionId: SearchSectionType) => {
      handleTabChange(sectionId);
    },
    [handleTabChange],
  );

  const tabItems: TabItem[] = useMemo(
    () => [
      {
        id: 'all',
        label: i18n.t('SEARCH.ALL_RESULTS'),
      },
      ...SEARCH_SECTIONS.map(section => ({
        id: section.id,
        label: i18n.t(section.labelKey),
        count: sectionData[section.id]?.items?.length || 0,
      })),
    ],
    [sectionData],
  );

  return (
    <View style={[tailwind.style('flex-1 bg-white'), { paddingTop: safeTopInset }]}>
      <SearchHeader
        searchText={searchText}
        isLoading={isLoading}
        onSearchChange={handleSearchChange}
        onClear={() => handleSearchChange('')}
        onBackPress={handleBackPress}
      />
      {searchText.trim().length >= 2 && (
        <View style={tailwind.style('pl-4 py-6')}>
          <Tabs items={tabItems} activeTabId={activeTab} onTabPress={handleTabChange} />
        </View>
      )}
      <FadeInView key={activeTab} style={tailwind.style('flex-1')}>
        <SearchContent
          showRecentSearches={showRecentSearches}
          recentSearches={recentSearches}
          searchText={searchText}
          activeTab={activeTab}
          isSearchCompleted={isSearchCompleted}
          sectionData={sectionData}
          tabData={tabData}
          expandedSections={expandedSections}
          searchQuery={searchQuery}
          allSectionsData={allSectionsData}
          listRefs={listRefs}
          getItemsToShow={getItemsToShow}
          onRecentSearchSelect={handleRecentSearchSelect}
          onClearRecentSearches={handleClearRecentSearches}
          onViewMore={handleViewMore}
          onLoadMore={handleLoadMore}
          onRetry={handleRetry}
          onTabChange={handleSectionTabChange}
          onEndReached={createEndReachedHandler}
          renderItem={renderItem}
        />
      </FadeInView>
    </View>
  );
};

export default SearchScreen;
