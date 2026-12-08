<?php
/** Lists remaining orders and reviews after the e2e cleanup. */

echo "--- orders ---\n";
$orders = wc_get_orders( array( 'limit' => -1, 'orderby' => 'ID', 'order' => 'ASC' ) );
if ( empty( $orders ) ) {
	echo "none\n";
}
foreach ( $orders as $order ) {
	// A refund is a separate order object without billing getters, so calling
	// get_billing_email() on one fatals and silently truncates this listing.
	if ( ! $order->get_type() || 'shop_order' !== $order->get_type() ) {
		printf(
			"#%d status=%s type=%s parent=%d\n",
			$order->get_id(),
			$order->get_status(),
			$order->get_type(),
			method_exists( $order, 'get_parent_id' ) ? $order->get_parent_id() : 0
		);
		continue;
	}
	printf(
		"#%d status=%s customer=%d email=%s\n",
		$order->get_id(),
		$order->get_status(),
		$order->get_customer_id(),
		$order->get_billing_email()
	);
}

echo "--- reviews ---\n";
$comments = get_comments( array( 'type' => 'review', 'status' => 'any' ) );
if ( empty( $comments ) ) {
	echo "none\n";
}
foreach ( $comments as $comment ) {
	printf(
		"#%d post=%d user=%d %s\n",
		$comment->comment_ID,
		$comment->comment_post_ID,
		$comment->user_id,
		$comment->comment_author
	);
}

echo "--- customer accounts ---\n";
foreach ( get_users( array( 'role' => 'customer' ) ) as $user ) {
	printf( "%d %s\n", $user->ID, $user->user_email );
}
