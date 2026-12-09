#import <React/RCTViewComponentView.h>
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

@class WolvyRNPlayer;

/// The Fabric component behind <WolvyPlayer> on iOS (codegen name WolvyPlayerView; the Wolvy iOS SDK
/// already has a class of that name).
@interface WolvyPlayerComponentView : RCTViewComponentView

/// The player this view shows. WolvyPlayerModule finds the view by its React tag in its own React
/// Native instance's view registry.
@property (nonatomic, readonly) WolvyRNPlayer *player;

@end

NS_ASSUME_NONNULL_END
