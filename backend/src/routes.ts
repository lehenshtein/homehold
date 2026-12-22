// Route aggregator, mirroring eneri-be's pattern: each app module's router
// gets imported and re-exported here, then mounted in app.ts.
import AuthenticationRoutes from './apps/authentication/authentication.router';
import UserRoutes from './apps/user/user.router';
import NoteRoutes from './apps/note/note.router';
import RecipeRoutes from './apps/recipe/recipe.router';
import ChatRoutes from './apps/recipe/chat/chat.router';
import SiteRoutes from './apps/recipe/sites.router';
import ShoppingRoutes from './apps/recipe/shopping.router';
import IsoMapRoutes from './apps/isomap/isomap.router';

export { AuthenticationRoutes, UserRoutes, NoteRoutes, RecipeRoutes, ChatRoutes, SiteRoutes, ShoppingRoutes, IsoMapRoutes };
